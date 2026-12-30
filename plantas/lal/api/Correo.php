<?php
/*
 * El ENVÍO POR CORREO (cuidado 43). Pedido del usuario (15/12/2026): «Vamos a implementar el envío de carnets por correo
 * electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó. Vamos a utilizar el correo que ya está
 * funcionando, el de certificaciones@avba.com.mx. Lo mismo para el perfil de guardia. Ellos también deben poder enviar el reporte de
 * incidencias al terminar su turno… Ellos puedan seleccionar las incidencias que desean reportar y enviarla a un correo que nos
 * proporcionen».
 *
 * El correo de SALIDA es el del Sistema de Gestión (certificaciones@avba.com.mx, el que ya funciona): su configuración se LEE, nunca se
 * escribe, de su base (la tabla avba_smtp_config, la que se edita allá) con los datos de su config.php leídos SIN ejecutarlo
 * (Planta::definesDe); si esa tabla no tiene datos, sus constantes MAIL_*. Así no hay otra contraseña que copiar ni que mantener, y
 * la contraseña nunca sale del servidor. En las pruebas (o si un día esta plataforma usa otro correo), las constantes CORREO_* del
 * config.php de la planta mandan.
 *
 * Los CORREOS DEL CLIENTE (correos_destinos, uno por planta: cada una su base) los registra Administración AVBA en Cuentas. El guardia
 * y el auxiliar sólo eligen de esa lista (así nadie manda los datos de la planta a cualquier correo); Administración y el administrador
 * de la planta pueden escribir otro. Cada envío queda en correos_envios (quién, cuándo, a quién, qué y si salió), con un tope por hora
 * por cuenta. Las tablas nacen completas (el hosting no deja ALTER).
 */
use PHPMailer\PHPMailer\PHPMailer;

final class Correo {
    /** A cuántos correos a la vez */
    public const MAX_DESTINOS = 6;
    /** Cuántos envíos por hora por cuenta (la caseta, menos) */
    public const POR_HORA = 20;
    public const POR_HORA_CASETA = 8;
    /** (TMZ) Los QR de cada empresa: caben todas las empresas de la planta en una hora */
    public const POR_HORA_EMPRESAS = 80;
    /** Lo más que pesa lo que se adjunta */
    public const MAX_BYTES = 15 * 1024 * 1024;
    /** De cuántas incidencias a la vez */
    public const MAX_INCIDENCIAS = 300;
    /** El guardia manda las incidencias de estas horas (las de su turno y el anterior) */
    public const HORAS_GUARDIA = 48;
    /** Con qué nombre sale el correo (la dirección es la del Sistema de Gestión) */
    public const NOMBRE_DE = 'AVBA Control de Accesos';

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS correos_destinos (
               id          INT AUTO_INCREMENT PRIMARY KEY,
               nombre      VARCHAR(120) NOT NULL DEFAULT '',
               correo      VARCHAR(190) NOT NULL,
               creado      DATETIME     NOT NULL,
               creado_por  VARCHAR(150) NOT NULL DEFAULT '',
               vigente     TINYINT(1)   NULL DEFAULT 1,
               quitado     DATETIME     NULL,
               quitado_por VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_vigente (correo, vigente)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS correos_envios (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               cuando         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               rol            VARCHAR(20)  NOT NULL DEFAULT '',
               tipo           VARCHAR(20)  NOT NULL,
               para           TEXT         NOT NULL,
               asunto         VARCHAR(255) NOT NULL DEFAULT '',
               adjunto        VARCHAR(190) NOT NULL DEFAULT '',
               bytes          INT          NOT NULL DEFAULT 0,
               items          MEDIUMTEXT   NULL,
               resumen        TEXT         NULL,
               resultado      VARCHAR(10)  NOT NULL,
               error          VARCHAR(500) NOT NULL DEFAULT '',
               KEY idx_cuando (cuando),
               KEY idx_usuario (usuario, cuando),
               KEY idx_tipo (tipo, cuando)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    private static function ahoraTxt(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private static function quien(array $usr): string { return mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150); }
    private static function rol(array $usr): string { return (string)($usr['rol'] ?? ''); }
    private static function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

    /* ── La configuración de salida ───────────────────────────────────────────────────────────────────────────────────────── */

    /**
     * [host, puerto, cifrado (ssl | tls | ninguna), usuario, clave, de, de_nombre, origen (propio | sistema_gestion |
     * sistema_gestion_config), firma] o null si no hay correo configurado. Ver la cabecera.
     */
    public static function config(): ?array {
        static $cfg = false;
        if ($cfg !== false) return $cfg;
        if (defined('SIN_CORREO') && SIN_CORREO) return $cfg = null;            // el área de pruebas no manda nada a nadie (cuidado 63)
        if (defined('CORREO_HOST') && trim((string)CORREO_HOST) !== '') {
            return $cfg = self::armar((string)CORREO_HOST, defined('CORREO_PORT') ? (int)CORREO_PORT : 465, defined('CORREO_CIFRADO') ? (string)CORREO_CIFRADO : 'ssl',
                                      defined('CORREO_USUARIO') ? (string)CORREO_USUARIO : '', defined('CORREO_CLAVE') ? (string)CORREO_CLAVE : '',
                                      defined('CORREO_DE') ? (string)CORREO_DE : '', 'propio', '');
        }
        // El del Sistema de Gestión: su config.php está en la raíz del sitio (public_html/config/config.php)
        $archivo = defined('CORREO_CONFIG_PRINCIPAL') ? (string)CORREO_CONFIG_PRINCIPAL : dirname(__DIR__, 2) . '/config/config.php';
        $d = Planta::definesDe($archivo);
        if (!$d) return $cfg = null;
        $f = self::filaPrincipal($d);
        if ($f && trim((string)($f['host'] ?? '')) !== '' && trim((string)($f['username'] ?? '')) !== '') {
            return $cfg = self::armar((string)$f['host'], (int)($f['port'] ?? 465), (string)($f['encryption'] ?? 'ssl'), (string)$f['username'],
                                      (string)($f['password'] ?? ''), (string)($f['from_email'] ?? ''), 'sistema_gestion', (string)($f['firma_nombre'] ?? ''));
        }
        if (trim((string)($d['MAIL_HOST'] ?? '')) !== '') {
            return $cfg = self::armar((string)$d['MAIL_HOST'], (int)($d['MAIL_PORT'] ?? 465), 'ssl', (string)($d['MAIL_USER'] ?? ''), (string)($d['MAIL_PASS'] ?? ''),
                                      (string)($d['MAIL_FROM'] ?? ''), 'sistema_gestion_config', '');
        }
        return $cfg = null;
    }
    private static function armar(string $host, int $puerto, string $cifrado, string $usuario, string $clave, string $de, string $origen, string $firma): ?array {
        $host = trim($host);
        if (!preg_match('/^[A-Za-z0-9.\-]{1,200}$/', $host)) return null;
        $c = strtolower(trim($cifrado));
        // Como el Sistema de Gestión: «tls» es STARTTLS y lo demás SSL. Sin cifrar, sólo en las pruebas (un servidor de correo de prueba)
        $c = $c === 'tls' ? 'tls' : (in_array($c, ['ninguna', 'none', 'no'], true) && defined('MODO_PRUEBAS') && MODO_PRUEBAS ? 'ninguna' : 'ssl');
        $de = trim($de) !== '' ? trim($de) : trim($usuario);
        if (!filter_var($de, FILTER_VALIDATE_EMAIL)) return null;
        return ['host' => $host, 'puerto' => $puerto > 0 && $puerto < 65536 ? $puerto : 465, 'cifrado' => $c, 'usuario' => trim($usuario),
                'clave' => $clave, 'de' => $de, 'de_nombre' => self::NOMBRE_DE, 'origen' => $origen, 'firma' => trim($firma)];
    }
    /** La fila de avba_smtp_config del Sistema de Gestión (sólo lectura) o null */
    private static function filaPrincipal(array $d): ?array {
        $host = (string)($d['DB_HOST'] ?? ''); $base = (string)($d['DB_NAME'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_.-]{1,100}$/', $host) || !preg_match('/^[A-Za-z0-9_]{1,64}$/', $base)) return null;
        try {
            $pdo = Database::abrir('mysql:host=' . $host . ';dbname=' . $base . ';charset=utf8mb4', (string)($d['DB_USER'] ?? ''), (string)($d['DB_PASS'] ?? ''),
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_TIMEOUT => 3]);
            $f = $pdo->query("SELECT * FROM avba_smtp_config WHERE id = 1")->fetch(PDO::FETCH_ASSOC);
            return $f ?: null;
        } catch (\Throwable $e) {
            error_log('[correo] no se pudo leer la configuración de correo del Sistema de Gestión: ' . $e->getMessage());
            return null;
        }
    }

    /** CORREO_ESTADO (Administración AVBA): ¿hay correo? De dónde sale (sin la contraseña) */
    public function estado(array $usr): array {
        if (self::rol($usr) !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA ve la configuración del correo.'];
        $c = self::config();
        if (!$c) return ['status' => 'success', 'configurado' => false,
                         'message' => 'No se encontró el correo del Sistema de Gestión (certificaciones@avba.com.mx): revisa su «Configuración de correo».'];
        return ['status' => 'success', 'configurado' => true, 'de' => $c['de'], 'de_nombre' => $c['de_nombre'], 'host' => $c['host'], 'puerto' => $c['puerto'],
                'cifrado' => $c['cifrado'], 'origen' => $c['origen'],
                'origen_texto' => $c['origen'] === 'propio' ? 'El correo de esta plataforma (config.php)'
                                : 'El correo del Sistema de Gestión (se configura allá; aquí sólo se usa)'];
    }

    /* ── Los correos del cliente ──────────────────────────────────────────────────────────────────────────────────────────── */

    private static function administra(array $usr): bool { return self::rol($usr) === 'ADMIN'; }
    /** Quién puede escribir un correo que no está en la lista: Administración y el administrador de la planta */
    public static function escribeOtros(array $usr): bool { return in_array(self::rol($usr), ['ADMIN', 'PLANTA'], true); }

    /** CORREO_DESTINOS: la lista (para elegir a quién se manda). Administración, la planta, la caseta y el auxiliar. */
    public function destinos(array $usr): array {
        if (!in_array(self::rol($usr), ['ADMIN', 'PLANTA', 'ACCESOS', 'AUXILIAR'], true)) return ['status' => 'error', 'message' => 'Esta cuenta no manda correos.'];
        $filas = $this->pdo->query("SELECT id, nombre, correo, creado, creado_por FROM correos_destinos WHERE vigente = 1 ORDER BY nombre = '', nombre, correo")->fetchAll(PDO::FETCH_ASSOC);
        $admin = self::administra($usr);
        return ['status' => 'success', 'configurado' => self::config() !== null, 'puede_otros' => self::escribeOtros($usr), 'administra' => $admin,
                'destinos' => array_map(fn($f) => ['id' => (int)$f['id'], 'nombre' => (string)$f['nombre'], 'correo' => (string)$f['correo']]
                                                  + ($admin ? ['creado' => (string)$f['creado'], 'por' => (string)$f['creado_por']] : []), $filas)];
    }
    /** CORREO_DESTINO_GUARDAR (Administración AVBA): agregar un correo del cliente (o cambiarle el nombre) */
    public function destinoGuardar(array $p, array $usr): array {
        if (!self::administra($usr)) return ['status' => 'error', 'message' => 'Los correos del cliente los registra Administración AVBA.'];
        $correo = mb_strtolower(trim((string)($p['correo'] ?? '')));
        $nombre = mb_substr(trim(preg_replace('/\s+/u', ' ', (string)($p['nombre'] ?? ''))), 0, 120);
        if ($correo === '' || mb_strlen($correo) > 190 || !filter_var($correo, FILTER_VALIDATE_EMAIL)) return ['status' => 'error', 'message' => 'Escribe un correo válido (por ejemplo, seguridad@cliente.com).'];
        $st = $this->pdo->prepare("SELECT id FROM correos_destinos WHERE correo = ? AND vigente = 1");
        $st->execute([$correo]);
        if ($id = (int)$st->fetchColumn()) {
            $this->pdo->prepare("UPDATE correos_destinos SET nombre = ? WHERE id = ?")->execute([$nombre, $id]);
            $msg = 'Ese correo ya estaba: se le puso el nombre «' . $nombre . '».';
        } else {
            $this->pdo->prepare("INSERT INTO correos_destinos (nombre, correo, creado, creado_por) VALUES (?, ?, ?, ?)")->execute([$nombre, $correo, self::ahoraTxt(), self::quien($usr)]);
            $msg = 'Se agregó ' . $correo . ' a los correos del cliente.';
        }
        return ['message' => $msg] + $this->destinos($usr);
    }
    /** CORREO_DESTINO_QUITAR (Administración AVBA): queda en el historial con quién lo quitó */
    public function destinoQuitar(array $p, array $usr): array {
        if (!self::administra($usr)) return ['status' => 'error', 'message' => 'Los correos del cliente los quita Administración AVBA.'];
        $st = $this->pdo->prepare("UPDATE correos_destinos SET vigente = NULL, quitado = ?, quitado_por = ? WHERE id = ? AND vigente = 1");
        $st->execute([self::ahoraTxt(), self::quien($usr), (int)($p['id'] ?? 0)]);
        return ['message' => $st->rowCount() ? 'Se quitó el correo.' : 'Ese correo ya no estaba.'] + $this->destinos($usr);
    }

    /**
     * A quién se manda: los correos de la lista elegidos (para: ids) y, de Administración y la planta, los que escriban (otros).
     * @return array{0: string[], 1: string} [correos, error]
     */
    private function para(array $p, array $usr): array {
        $ids = $p['para'] ?? [];
        if (is_string($ids)) $ids = preg_split('/[\s,;]+/', $ids, -1, PREG_SPLIT_NO_EMPTY);
        $ids = array_values(array_unique(array_filter(array_map('intval', is_array($ids) ? $ids : []))));
        $correos = [];
        if ($ids) {
            $st = $this->pdo->prepare("SELECT correo FROM correos_destinos WHERE vigente = 1 AND id IN (" . implode(',', array_fill(0, count($ids), '?')) . ")");
            $st->execute($ids);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $c) $correos[mb_strtolower((string)$c)] = true;
            if (count($correos) < count($ids)) return [[], 'Uno de los correos elegidos ya no está en la lista: vuelve a abrir la ventana.'];
        }
        $otros = trim((string)($p['otros'] ?? ''));
        if ($otros !== '') {
            if (!self::escribeOtros($usr)) return [[], 'Esta cuenta sólo manda a los correos del cliente que registró Administración AVBA.'];
            foreach (preg_split('/[\s,;]+/', $otros, -1, PREG_SPLIT_NO_EMPTY) as $c) {
                $c = mb_strtolower(trim($c, " \t<>\"'"));
                if (mb_strlen($c) > 190 || !filter_var($c, FILTER_VALIDATE_EMAIL)) return [[], '«' . mb_substr($c, 0, 60) . '» no es un correo válido.'];
                $correos[$c] = true;
            }
        }
        if (!$correos) return [[], 'Elige a quién se manda.'];
        if (count($correos) > self::MAX_DESTINOS) return [[], 'A lo más ' . self::MAX_DESTINOS . ' correos a la vez.'];
        return [array_keys($correos), ''];
    }

    /** Cuántos envíos lleva la cuenta en la última hora; '' si puede mandar otro */
    private function topeHora(array $usr, int $tope = 0): string {
        $tope = $tope ?: (ControlAccesos::esCaseta($usr) ? self::POR_HORA_CASETA : self::POR_HORA);
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM correos_envios WHERE usuario = ? AND cuando >= ?");
        $st->execute([(string)($usr['usuario'] ?? ''), date('Y-m-d H:i:s', ControlAccesos::ahora() - 3600)]);
        return (int)$st->fetchColumn() >= $tope ? 'Ya se mandaron ' . $tope . ' correos desde esta cuenta en la última hora: espera un poco.' : '';
    }

    /* ── Mandar ───────────────────────────────────────────────────────────────────────────────────────────────────────────── */

    /**
     * Manda un correo y lo anota. $adjuntos: [[ruta, nombre], …]. Responde ['ok' => bool, 'message' => texto para la pantalla].
     * Lo que sale de la persona (nombres, empresas) va sólo al correo y al PDF; en la bitácora, sólo los ids y cuántos.
     */
    private function enviar(array $usr, string $tipo, array $para, string $asunto, string $html, string $texto, array $adjuntos, array $items, array $resumen): array {
        $cfg = self::config();
        $bytes = 0;
        foreach ($adjuntos as [$ruta]) $bytes += (int)@filesize($ruta);
        $nombreAdj = implode(', ', array_map(fn($a) => (string)$a[1], $adjuntos));
        $error = '';
        if (defined('SIN_CORREO') && SIN_CORREO) $error = 'en el área de pruebas no sale ningún correo (en la planta sí llega).';
        elseif (!$cfg) $error = 'No hay correo de salida: revisa la «Configuración de correo» del Sistema de Gestión.';
        elseif ($bytes > self::MAX_BYTES) $error = 'Lo que se adjunta pesa ' . number_format($bytes / 1048576, 1) . ' MB (a lo más ' . (self::MAX_BYTES / 1048576) . ' MB): manda menos a la vez.';
        else {
            // La base del hosting cierra una conexión que pasa 20 segundos sin usarse: con el correo lento ya no se podía anotar el envío (y salía un error aunque hubiera llegado)
            try { $this->pdo->exec('SET SESSION wait_timeout = 900'); } catch (\Throwable $e) { error_log('[correo] ' . $e->getMessage()); }
            $error = self::mandar($cfg, $para, $asunto, $html, $texto, $adjuntos);
        }
        $this->pdo->prepare("INSERT INTO correos_envios (cuando, usuario, usuario_nombre, rol, tipo, para, asunto, adjunto, bytes, items, resumen, resultado, error)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                  ->execute([self::ahoraTxt(), (string)($usr['usuario'] ?? ''), self::quien($usr), self::rol($usr), $tipo, implode(', ', $para),
                             mb_substr($asunto, 0, 255), mb_substr($nombreAdj, 0, 190), $bytes, json_encode(array_values($items)),
                             json_encode($resumen, JSON_UNESCAPED_UNICODE), $error === '' ? 'enviado' : 'error', mb_substr($error, 0, 500)]);
        // A la pantalla, el primer renglón de lo que respondió el servidor de correo (lo demás queda en la bitácora)
        if ($error !== '') return ['ok' => false, 'message' => 'No se pudo enviar el correo: ' . trim((string)strtok($error, "\r\n"))];
        return ['ok' => true, 'message' => 'Se envió a ' . implode(', ', $para) . '.'];
    }
    /** El envío con PHPMailer: '' si salió; si no, por qué (en español, sin la contraseña) */
    private static function mandar(array $cfg, array $para, string $asunto, string $html, string $texto, array $adjuntos): string {
        if (!class_exists(PHPMailer::class)) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return 'no está instalado el programa de correo (PHPMailer).';
            require_once $autoload;
            if (!class_exists(PHPMailer::class)) return 'no está instalado el programa de correo (PHPMailer).';
        }
        $m = new PHPMailer(true);
        try {
            $m->setLanguage('es');
            $m->isSMTP();
            $m->Host = $cfg['host'];
            $m->Port = (int)$cfg['puerto'];
            $m->SMTPAuth = $cfg['usuario'] !== '';
            if ($m->SMTPAuth) { $m->Username = $cfg['usuario']; $m->Password = $cfg['clave']; }
            if ($cfg['cifrado'] === 'tls') $m->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
            elseif ($cfg['cifrado'] === 'ninguna') { $m->SMTPSecure = ''; $m->SMTPAutoTLS = false; }
            else $m->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
            $m->Timeout = 15; $m->getSMTPInstance()->Timelimit = 15;      // lo que se espera cada respuesta (por omisión, 5 minutos)
            $m->CharSet = PHPMailer::CHARSET_UTF8;
            $m->setFrom($cfg['de'], $cfg['de_nombre']);
            foreach ($para as $c) $m->addAddress($c);
            $m->Subject = $asunto;
            $m->isHTML(true);
            $m->Body = $html;
            $m->AltBody = $texto;
            foreach ($adjuntos as [$ruta, $nombre]) $m->addAttachment($ruta, $nombre, PHPMailer::ENCODING_BASE64, 'application/pdf');
            $m->send();
            return '';
        } catch (\Throwable $e) {
            $msg = trim((string)($m->ErrorInfo !== '' ? $m->ErrorInfo : $e->getMessage()));
            error_log('[correo] ' . $msg);
            return $msg !== '' ? $msg : 'el servidor de correo no respondió.';
        }
    }

    /** El cuerpo del correo: el título, lo de adentro y quién lo manda (desde qué planta) */
    private static function cuerpo(string $titulo, string $dentro, array $usr, string $nota): string {
        $cfg = self::config();
        $firma = $cfg && $cfg['firma'] !== '' ? $cfg['firma'] : 'AVBA Inspections, Certifications and Maintenance';
        return '<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a2e;font-size:14px;line-height:1.45;max-width:720px">'
             . '<div style="background:#0B2545;color:#ffffff;padding:14px 18px;border-radius:8px 8px 0 0;font-size:17px;font-weight:bold">' . self::h($titulo) . '</div>'
             . '<div style="border:1px solid #dfe5ef;border-top:0;padding:16px 18px;border-radius:0 0 8px 8px">'
             . ($nota !== '' ? '<p style="margin:0 0 12px;padding:10px 12px;background:#eef3f9;border-radius:6px">' . nl2br(self::h($nota)) . '</p>' : '')
             . $dentro
             . '<p style="margin:16px 0 0;font-size:12px;color:#5a6072">Lo envió ' . self::h(self::quien($usr)) . ' (' . self::h(self::nombreRol($usr)) . ') desde la plataforma de control de accesos de AVBA'
             . self::h(' · Planta ' . Planta::nombrePublico()) . ', el ' . self::h(Tablero::fechaHora(self::ahoraTxt())) . '. ' . self::h($firma) . '.</p>'
             . '</div></div>';
    }
    /** « · Planta La Laguna»: quien recibe un correo no conoce las siglas (cuidado 50) */
    private static function planta(): string { return ' · Planta ' . Planta::nombrePublico(false); }
    private static function nombreRol(array $usr): string {
        return ['ADMIN' => 'Administración AVBA', 'PLANTA' => 'administrador de la planta', 'ACCESOS' => 'guardia de caseta', 'AUXILIAR' => 'auxiliar',
                'REVISOR' => 'revisión documental de AVBA', 'MEDICOQUANTUM' => 'servicio médico de Quantum', 'PROVEEDOR' => 'empresa contratista', 'SISTEMA' => 'aviso automático'][self::rol($usr)] ?? self::rol($usr);
    }

    /**
     * El aviso del control documental (api/Documental.php, cuidado 51): a los correos de la empresa, cuando la revisión observa o
     * rechaza uno de sus documentos, y el de lo que está por vencer (api/Vencimientos.php). El tope lo lleva quien lo manda; en la bitácora
     * como «documental» o «vencimientos» (sólo los ids de los documentos). ['ok' => bool, 'message' => texto]
     */
    public function avisoDocumental(array $usr, array $para, string $asunto, string $titulo, string $dentro, string $texto, array $items, string $tipo = 'documental'): array {
        $para = array_slice(array_values(array_filter($para, fn($c) => filter_var($c, FILTER_VALIDATE_EMAIL))), 0, self::MAX_DESTINOS);
        if (!$para) return ['ok' => false, 'message' => 'La empresa no tiene un correo válido.'];
        return $this->enviar($usr, $tipo, $para, $asunto, self::cuerpo($titulo, $dentro, $usr, ''), $texto, [], $items, ['tipo' => $tipo]);
    }

    /**
     * La invitación del control documental (api/Documental.php, cuidado 51): al correo que escribió el administrador de la planta (o
     * Administración AVBA), la dirección del portal con su usuario y su contraseña para que suba sus documentos. Con la nota de quien invita
     * arriba. En la bitácora como «invitacion» (sólo el id de la invitación; la contraseña no se guarda). ['ok' => bool, 'message' => texto]
     */
    public function invitacionDocumental(array $usr, string $para, string $asunto, string $titulo, string $dentro, string $texto, string $nota, int $id): array {
        if (!filter_var($para, FILTER_VALIDATE_EMAIL)) return ['ok' => false, 'message' => 'No es un correo válido.'];
        return $this->enviar($usr, 'invitacion', [$para], $asunto, self::cuerpo($titulo, $dentro, $usr, $nota), $texto, [], [$id], ['tipo' => 'invitacion']);
    }
    /** El acceso al área de pruebas (api/AreaAccesos.php, cuidado 63): su usuario y su contraseña. En la bitácora como «acceso_prueba» (sólo el id; la contraseña no se guarda) */
    public function accesoPrueba(array $usr, string $para, string $asunto, string $dentro, string $texto, int $id): array {
        if (!filter_var($para, FILTER_VALIDATE_EMAIL)) return ['ok' => false, 'message' => 'No es un correo válido.'];
        return $this->enviar($usr, 'acceso_prueba', [$para], $asunto, self::cuerpo($asunto, $dentro, $usr, ''), $texto, [], [$id], ['tipo' => 'acceso_prueba']);
    }
    /** Cuántos correos de un tipo mandó la cuenta en los últimos $segundos (el tope de las invitaciones) */
    public function cuantos(array $usr, string $tipo, int $segundos): int {
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM correos_envios WHERE usuario = ? AND tipo = ? AND cuando >= ?");
        $st->execute([(string)($usr['usuario'] ?? ''), $tipo, date('Y-m-d H:i:s', ControlAccesos::ahora() - $segundos)]);
        return (int)$st->fetchColumn();
    }

    /** CORREO_PRUEBA (Administración AVBA): un correo corto a un correo escrito o de la lista, para ver que sale */
    public function prueba(array $p, array $usr): array {
        if (!self::administra($usr)) return ['status' => 'error', 'message' => 'Sólo Administración AVBA manda el correo de prueba.'];
        if (($t = $this->topeHora($usr)) !== '') return ['status' => 'error', 'message' => $t];
        [$para, $err] = $this->para($p, $usr);
        if ($err !== '') return ['status' => 'error', 'message' => $err];
        $asunto = 'Prueba del correo · AVBA Control de Accesos' . self::planta();
        $html = self::cuerpo($asunto, '<p style="margin:0">Este es un correo de prueba: si te llegó, la plataforma ya puede mandar los carnets de ingreso y los reportes de incidencias a este correo.</p>', $usr, '');
        $r = $this->enviar($usr, 'prueba', $para, $asunto, $html, 'Correo de prueba de la plataforma de control de accesos de AVBA.', [], [], []);
        return ['status' => $r['ok'] ? 'success' : 'error', 'message' => $r['ok'] ? 'Se mandó el correo de prueba a ' . implode(', ', $para) . '. Revisa que llegue (también en «Spam»).' : $r['message']];
    }

    /** CORREOS_ENVIADOS (Administración AVBA y la planta): los últimos envíos */
    public function enviados(array $usr): array {
        if (!in_array(self::rol($usr), ['ADMIN', 'PLANTA'], true)) return ['status' => 'error', 'message' => 'Esta cuenta no ve los correos enviados.'];
        $filas = $this->pdo->query("SELECT * FROM correos_envios ORDER BY id DESC LIMIT 50")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'success', 'envios' => array_map(fn($f) => [
            'cuando' => (string)$f['cuando'], 'quien' => (string)($f['usuario_nombre'] ?: $f['usuario']), 'rol' => (string)$f['rol'], 'tipo' => (string)$f['tipo'],
            'para' => (string)$f['para'], 'asunto' => (string)$f['asunto'], 'adjunto' => (string)$f['adjunto'], 'bytes' => (int)$f['bytes'],
            'n' => count((array)json_decode((string)$f['items'], true)), 'resultado' => (string)$f['resultado'], 'error' => (string)$f['error'],
        ], $filas)];
    }

    /* ── Las incidencias ──────────────────────────────────────────────────────────────────────────────────────────────────── */

    public static function mandaIncidencias(array $usr): bool { return in_array(self::rol($usr), ['ACCESOS', 'ADMIN', 'PLANTA'], true); }

    /**
     * INC_CORREO: las incidencias elegidas (ids), en el cuerpo del correo y en un PDF adjunto, a los correos elegidos. El guardia,
     * sólo las de las últimas HORAS_GUARDIA horas (las de su turno). Las fotos de la caseta se quedan en el teléfono que las tomó
     * (cuidado 7); la evidencia del supervisor sí va en el PDF.
     */
    public function enviarIncidencias(array $p, array $usr): array {
        if (!self::mandaIncidencias($usr)) return ['status' => 'error', 'message' => 'Esta cuenta no manda incidencias por correo.'];
        $ids = $p['ids'] ?? [];
        if (is_string($ids)) $ids = preg_split('/[\s,;]+/', $ids, -1, PREG_SPLIT_NO_EMPTY);
        $ids = array_values(array_unique(array_filter(array_map('intval', is_array($ids) ? $ids : []))));
        if (!$ids) return ['status' => 'error', 'message' => 'Elige las incidencias que se mandan.'];
        if (count($ids) > self::MAX_INCIDENCIAS) return ['status' => 'error', 'message' => 'A lo más ' . self::MAX_INCIDENCIAS . ' incidencias en un correo.'];
        if (($t = $this->topeHora($usr)) !== '') return ['status' => 'error', 'message' => $t];
        [$para, $err] = $this->para($p, $usr);
        if ($err !== '') return ['status' => 'error', 'message' => $err];
        $desde = ControlAccesos::esCaseta($usr) ? date('Y-m-d H:i:s', ControlAccesos::ahora() - self::HORAS_GUARDIA * 3600) : null;
        $inc = (new ControlAccesos($this->pdo))->incidenciasPorIds($ids, $usr, $desde);
        if (!$inc) return ['status' => 'error', 'message' => ControlAccesos::esCaseta($usr)
            ? 'Esas incidencias ya no están (o son de hace más de ' . self::HORAS_GUARDIA . ' horas: ésas las manda Administración).'
            : 'Esas incidencias ya no están.'];
        $faltan = count($ids) - count($inc);
        $pdf = $this->pdfIncidencias($inc, $usr);
        if (isset($pdf['error'])) return ['status' => 'error', 'message' => $pdf['error']];
        $turnos = self::textoTurnos($inc);
        $n = count($inc);
        $asunto = 'Incidencias' . self::planta() . ' · ' . $turnos . ' (' . $n . ')';
        $nota = mb_substr(trim((string)($p['nota'] ?? '')), 0, 1000);
        $tabla = '<p style="margin:0 0 10px">' . ($n === 1 ? 'Se reporta 1 incidencia' : 'Se reportan ' . $n . ' incidencias') . ' · ' . self::h($turnos) . '. ' . ($n === 1 ? 'Va' : 'Van') . ' también en el PDF adjunto.</p>'
               . '<table cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:13px">'
               . '<tr style="background:#0C447C;color:#ffffff;text-align:left"><th>Cuándo y qué</th><th>Quién</th></tr>';
        foreach ($inc as $i) {      // en dos renglones: en un teléfono las siete columnas no cabían
            $tabla .= '<tr style="vertical-align:top"><td>' . self::h(Tablero::fechaHora((string)$i['capturado'])) . '<br><span style="color:#8A3B00;font-weight:bold">' . self::h($i['tipo_nombre']) . '</span></td>'
                    . '<td>' . ((string)$i['codigo'] !== '' ? '<b>' . self::h($i['codigo']) . '</b> · ' : '') . self::h($i['persona']) . (($i['empresa'] ?? '') !== '' ? '<br><span style="color:#5a6072">' . self::h($i['empresa']) . '</span>' : '') . '</td></tr>'
                    . '<tr style="border-bottom:1px solid #dfe5ef"><td colspan="2" style="padding-top:0">' . ((string)$i['detalle'] !== '' ? self::h($i['detalle']) . '<br>' : '')
                    . '<span style="color:#5a6072">Reportó ' . self::h($i['nombre']) . ($i['supervisor'] ? ' (supervisor)' : '') . '</span></td></tr>';
        }
        $tabla .= '</table>';
        $texto = 'Incidencias' . self::planta() . ' · ' . $turnos . "\n\n" . implode("\n", array_map(fn($i) =>
            Tablero::fechaHora((string)$i['capturado']) . ' · ' . $i['tipo_nombre'] . ' · ' . ($i['codigo'] !== '' ? 'ID ' . $i['codigo'] . ' · ' : '') . $i['persona']
            . ($i['detalle'] !== '' ? ' · ' . $i['detalle'] : ''), $inc));
        $html = self::cuerpo('Reporte de incidencias' . self::planta(), $tabla, $usr, $nota);
        $adj = 'Incidencias_' . strtoupper(Planta::clave()) . '_' . date('Y-m-d', ControlAccesos::ahora()) . '.pdf';
        $r = $this->enviar($usr, 'incidencias', $para, $asunto, $html, $texto, [[$pdf['ruta'], $adj]], array_column($inc, 'id'),
                           ['n' => $n, 'turnos' => $turnos, 'paginas' => $pdf['paginas']]);
        @unlink($pdf['ruta']);
        if (!$r['ok']) return ['status' => 'error', 'message' => $r['message']];
        return ['status' => 'success', 'enviadas' => array_column($inc, 'id'), 'cuando' => self::ahoraTxt(), 'para' => $para,
                'message' => ($n === 1 ? 'Se envió 1 incidencia' : 'Se enviaron ' . $n . ' incidencias') . ' a ' . implode(', ', $para) . '.'
                           . ($faltan > 0 ? ' ' . ($faltan === 1 ? '1 ya no estaba' : $faltan . ' ya no estaban') . ' (se quitó o es de un día omitido).' : '')];
    }
    /** «Turno de día del 15/12/2026» o, con varios, «del 14/12/2026 al 15/12/2026» */
    private static function textoTurnos(array $inc): string {
        $t = [];
        foreach ($inc as $i) $t[(string)$i['turno']] = true;
        $t = array_keys($t); sort($t);
        if (count($t) === 1 && preg_match('/^(\d{4}-\d{2}-\d{2})-([DN])$/', $t[0], $m))
            return ($m[2] === 'D' ? 'Turno de día del ' : 'Turno de noche del ') . Tablero::fecha($m[1]);
        $f = array_map(fn($x) => substr((string)$x, 0, 10), $t);
        return min($f) === max($f) ? 'Turnos del ' . Tablero::fecha(min($f)) : 'Del ' . Tablero::fecha(min($f)) . ' al ' . Tablero::fecha(max($f));
    }
    /** El PDF de las incidencias elegidas (hoja horizontal, como el del tablero): ['ruta', 'paginas'] o ['error'] */
    private function pdfIncidencias(array $inc, array $usr): array {
        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['error' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        // La evidencia del supervisor (la de la caseta se queda en el teléfono que registró la incidencia)
        $fotos = [];
        $conFoto = array_values(array_filter($inc, fn($i) => $i['supervisor'] && $i['con_foto']));
        if ($conFoto) {
            $st = $this->pdo->prepare('SELECT id, foto, foto_mini FROM accesos_incidencias WHERE id IN (' . implode(',', array_fill(0, count($conFoto), '?')) . ')');
            $st->execute(array_map(fn($i) => (int)$i['id'], $conFoto));
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                $rel = (string)($f['foto_mini'] !== '' ? $f['foto_mini'] : $f['foto']);
                if ($rel === '' || strpos($rel, '..') !== false) continue;
                $abs = ControlAccesos::carpeta() . $rel;
                if (is_file($abs) && @getimagesize($abs)) $fotos[(int)$f['id']] = $abs;
            }
        }
        $h = fn($s) => self::h($s);
        $logo = realpath(__DIR__ . '/../assets/logos/avba.png');
        $lista = array_reverse($inc);                                        // de la más antigua a la más reciente
        $html = '<style>body{font-family:sans-serif;color:#1a1a2e;font-size:9.5pt}h2{font-size:12pt;color:#0C447C;margin:6mm 0 2mm}'
              . 'table.t{border-collapse:collapse;width:100%;font-size:8.8pt}table.t th{background:#0C447C;color:#fff;font-weight:bold;padding:1.6mm 2mm;text-align:left}'
              . 'table.t td{padding:1.4mm 2mm;border-bottom:0.2mm solid #dfe5ef;vertical-align:top}.nota{font-size:8.3pt;color:#5a6072}.tipo{color:#8A3B00;font-weight:bold}</style>'
              . '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
              . '<td style="width:42mm;vertical-align:middle">' . ($logo ? '<img src="' . $h($logo) . '" style="width:38mm">' : '') . '</td>'
              . '<td style="vertical-align:middle;padding-left:4mm"><div style="font-size:17pt;font-weight:bold;color:#0C447C">REPORTE DE INCIDENCIAS' . $h(mb_strtoupper(self::planta(), 'UTF-8')) . '</div>'
              . '<div style="font-size:11pt">' . $h(self::textoTurnos($inc)) . ' · ' . (count($inc) === 1 ? '1 incidencia' : count($inc) . ' incidencias') . '</div>'
              . '<div class="nota">Lo envió ' . $h(self::quien($usr)) . ' (' . $h(self::nombreRol($usr)) . ') el ' . $h(Tablero::fechaHora(self::ahoraTxt())) . '.</div></td></tr></table>'
              . '<table class="t" repeat_header="1" style="margin-top:5mm"><thead><tr><th width="4%">N.º</th><th width="11%">Fecha y hora</th><th width="6%">Turno</th><th width="12%">Tipo</th>'
              . '<th width="6%">ID</th><th width="15%">Nombre</th><th width="12%">Empresa</th><th width="' . ($fotos ? 17 : 26) . '%">Qué pasó</th><th width="9%">Reportó</th>'
              . ($fotos ? '<th width="9%">Evidencia</th>' : '') . '</tr></thead><tbody>';
        foreach ($lista as $j => $i) {
            $foto = $fotos[(int)$i['id']] ?? null;
            $tn = substr((string)$i['turno'], -1);
            $html .= '<tr><td style="color:#5a6072">' . ($j + 1) . '</td><td style="white-space:nowrap">' . $h(Tablero::fechaHora((string)$i['capturado'])) . '</td>'
                   . '<td>' . ($tn === 'N' ? 'Noche' : ($tn === 'D' ? 'Día' : '')) . '</td><td class="tipo">' . $h($i['tipo_nombre']) . '</td>'
                   . '<td><b>' . $h($i['codigo']) . '</b></td><td>' . $h($i['persona']) . '</td><td' . ($i['en_base'] === false ? ' style="color:#8b91a0"' : '') . '>'
                   . $h($i['codigo'] === '' ? '' : (($i['empresa'] ?? '') !== '' ? $i['empresa'] : ($i['en_base'] === false ? 'No está en la base' : ''))) . '</td>'
                   . '<td>' . $h($i['detalle']) . '</td><td>' . $h($i['nombre']) . ($i['supervisor'] ? ' (supervisor)' : '') . '</td>'
                   . ($fotos ? '<td>' . ($foto ? '<img src="' . $h($foto) . '" style="width:22mm">' : '') . '</td>' : '') . '</tr>';
        }
        $html .= '</tbody></table>'
               . ($fotos ? '<p class="nota">Evidencia: la foto que tomó el supervisor al levantar la incidencia.</p>' : '')
               . '<p class="nota">Las fotos de la caseta se quedan en el teléfono que registró la incidencia. Nombre y empresa, los de la base del personal; '
               . 'de quien no está en ella, lo que leyó la cámara. Turno: el de la cuenta de quien la registró; si no tiene turno, el del reloj (día 07:00 a 19:00, noche 19:00 a 07:00).</p>';
        try {
            $mpdf = new \Mpdf\Mpdf(['mode' => 'utf-8', 'format' => 'A4', 'orientation' => 'L', 'margin_top' => 10, 'margin_bottom' => 14,
                                    'margin_left' => 10, 'margin_right' => 10, 'margin_header' => 0, 'margin_footer' => 6, 'tempDir' => self::tmpMpdf()]);
            $mpdf->SetTitle('Incidencias' . self::planta());
            $mpdf->SetAuthor('AVBA Control de Accesos');
            $mpdf->SetFooter('Reporte de incidencias' . self::planta() . '||Página {PAGENO} de {nbpg}');
            $mpdf->WriteHTML($html);
            $ruta = Tablero::carpetaReportes() . 'CORREO_INC_' . bin2hex(random_bytes(8)) . '.pdf';
            $mpdf->Output($ruta, 'F');
            return ['ruta' => $ruta, 'paginas' => (int)$mpdf->page];
        } catch (\Throwable $e) {
            error_log('[correo] PDF de incidencias: ' . $e->getMessage());
            return ['error' => 'No se pudo armar el PDF de las incidencias.'];
        }
    }
    /** La carpeta temporal de mPDF (la de reportes, como el tablero) */
    public static function tmpMpdf(): string {
        $d = Tablero::carpetaReportes() . 'tmp-mpdf';
        if (!is_dir($d)) @mkdir($d, 0755, true);
        return $d;
    }

    /** INC_CORREO_ESTADO: de esas incidencias, cuáles ya se mandaron por correo (los últimos 7 días): {id: {cuando, quien, para}} */
    public function incidenciasEnviadas(array $p, array $usr): array {
        if (!self::mandaIncidencias($usr)) return ['status' => 'error', 'message' => 'Esta cuenta no manda incidencias por correo.'];
        $ids = $p['ids'] ?? [];
        if (is_string($ids)) $ids = preg_split('/[\s,;]+/', $ids, -1, PREG_SPLIT_NO_EMPTY);
        $quiero = array_flip(array_filter(array_map('intval', is_array($ids) ? $ids : [])));
        $out = [];
        if ($quiero) {
            $st = $this->pdo->prepare("SELECT cuando, usuario_nombre, para, items FROM correos_envios WHERE tipo = 'incidencias' AND resultado = 'enviado' AND cuando >= ? ORDER BY id");
            $st->execute([date('Y-m-d H:i:s', ControlAccesos::ahora() - 7 * 86400)]);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                foreach ((array)json_decode((string)$f['items'], true) as $id) {
                    if (isset($quiero[(int)$id])) $out[(int)$id] = ['cuando' => (string)$f['cuando'], 'quien' => (string)$f['usuario_nombre'], 'para' => (string)$f['para']];
                }
            }
        }
        return ['status' => 'success', 'enviadas' => (object)$out];
    }

    /* ── Los carnets de ingreso (CDU) ─────────────────────────────────────────────────────────────────────────────────────── */

    public static function mandaCarnets(array $usr): bool { return in_array(self::rol($usr), ['ADMIN', 'PLANTA', 'AUXILIAR'], true); }

    /** Los carnets que pide la pantalla (los mismos filtros de CARNETS_INGRESO), todos: ['gente', 'info'] o ['error'] */
    private function carnets(array $p, array $usr): array {
        $per = new Personal($this->pdo);
        $q = array_intersect_key($p, array_flip(['quien', 'desde', 'hasta', 'ids', 'empresa', 'orden']));
        $gente = []; $info = null; $desde = 0;
        for ($vuelta = 0; $vuelta < 100; $vuelta++) {
            $r = $per->carnetsIngreso($q + ['desde_n' => $desde], $usr);
            if (($r['status'] ?? '') !== 'success') return ['error' => (string)($r['message'] ?? 'No se pudieron armar los carnets.')];
            if ($info === null) $info = $r;
            $gente = array_merge($gente, $r['carnets'] ?? []);
            if (!isset($r['siguiente']) || $r['siguiente'] === null) break;
            $desde = (int)$r['siguiente'];
        }
        if (!$gente) return ['error' => ($q['quien'] ?? '') === 'fechas' ? 'Nadie entró a la base esos días: no hay carnets que mandar.' : 'No hay a quién imprimirle carnet con eso.'];
        return ['gente' => $gente, 'info' => $info];
    }

    /** CARNETS_PDF: el PDF de los carnets (el mismo diseño de carnets.html) para verlo o guardarlo */
    public function pdfCarnets(array $p, array $usr): array {
        if (!self::mandaCarnets($usr)) return ['status' => 'error', 'message' => 'Esta cuenta no imprime los carnets de ingreso.'];
        $c = $this->carnets($p, $usr);
        if (isset($c['error'])) return ['status' => 'error', 'message' => $c['error']];
        $pdf = CarnetsPdf::generar($c['gente'], ($p['orden'] ?? '') === 'empresa' && ($p['quien'] ?? '') !== 'empresa');
        if (isset($pdf['error'])) return ['status' => 'error', 'message' => $pdf['error']];
        return ['status' => 'success', 'archivo' => $pdf['archivo'], 'url' => 'descargar.php?tipo=carnets&f=' . rawurlencode($pdf['archivo']),
                'carnets' => count($c['gente']), 'hojas' => $pdf['hojas'], 'paginas' => $pdf['paginas'], 'bytes' => $pdf['bytes']];
    }

    /**
     * (TMZ, cuidado 54) BASE_EMPRESAS_ENVIAR {empresa, solo_nuevos}: los QR de toda la gente de una empresa, en un PDF, al correo que está
     * frente a esa empresa en la base de la planta (nadie lo escribe aquí: así no se manda a otro lado). solo_nuevos: a quien todavía no
     * se le ha mandado el suyo.
     */
    public function enviarQrEmpresa(array $p, array $usr): array {
        if (!BaseEmpresas::puede($usr)) return ['status' => 'error', 'message' => 'Sólo Administración AVBA y el administrador de la planta mandan los QR.'];
        if (($t = $this->topeHora($usr, self::POR_HORA_EMPRESAS)) !== '') return ['status' => 'error', 'message' => $t];
        $be = new BaseEmpresas($this->pdo);
        $clave = (string)($p['empresa'] ?? '');
        $e = $be->gente($clave, !empty($p['solo_nuevos']));
        if (!$e) return ['status' => 'error', 'message' => 'Esa empresa ya no está en la base.'];
        if (!$e['correos']) return ['status' => 'error', 'message' => $e['nombre'] . ' no tiene correo: agrégalo en «Personal por empresa».'];
        if (!$e['gente']) return ['status' => 'error', 'message' => $e['nombre'] . (!empty($p['solo_nuevos']) ? ' no tiene a nadie nuevo: ya se mandaron todos sus QR.' : ' no tiene a nadie en la base.')];
        $gente = $e['gente']; $n = count($gente);
        $pdf = CarnetsPdf::generar($gente, false);
        if (isset($pdf['error'])) return ['status' => 'error', 'message' => $pdf['error']];
        $hoy = date('Y-m-d', ControlAccesos::ahora());
        $asunto = 'QR de ingreso · ' . $e['nombre'] . ' · Planta ' . Planta::nombrePublico(false) . ' (' . $n . ')';
        $lista = '<table cellspacing="0" cellpadding="5" style="border-collapse:collapse;font-size:13px;margin-top:6px"><tr style="background:#06407C;color:#ffffff;text-align:left"><th>QR</th><th>Nombre</th></tr>';
        foreach ($gente as $g) $lista .= '<tr style="border-bottom:1px solid #dfe5ef"><td><b>' . self::h($g['texto']) . '</b></td><td>' . self::h($g['nombre']) . '</td></tr>';
        $dentro = '<p style="margin:0 0 8px">' . ($n === 1 ? 'Va adjunto el QR de ingreso de 1 persona' : 'Van adjuntos los QR de ingreso de ' . $n . ' personas') . ' de <b>' . self::h($e['nombre']) . '</b>. '
                . 'El QR es personal: cada quien enseña el suyo en la caseta, impreso o en su teléfono. Sólo entra quien la planta tenga como apto.</p>' . $lista . '</table>'
                . '<p style="margin:14px 0 0">Para imprimirlos: papel Carta, al 100 % («Tamaño real»), a doble cara volteando por el borde largo. Se recortan por las líneas punteadas.</p>';
        $texto = $asunto . "\n\nVan adjuntos los QR de ingreso. Cada quien enseña el suyo en la caseta, impreso o en su teléfono. Sólo entra quien la planta tenga como apto.\n\n"
               . implode("\n", array_map(fn($g) => $g['texto'] . ' · ' . $g['nombre'], $gente));
        $adj = 'QR_' . trim((string)preg_replace('/[^A-Z0-9]+/', '_', $clave), '_') . '_' . $hoy . '.pdf';
        $r = $this->enviar($usr, 'qr_empresa', $e['correos'], $asunto, self::cuerpo('QR de ingreso · Planta ' . Planta::nombrePublico(false), $dentro, $usr, ''), $texto, [[$pdf['ruta'], $adj]],
                           array_column($gente, 'codigo'), ['n' => $n, 'hojas' => $pdf['hojas']]);
        if (!$r['ok']) return ['status' => 'error', 'message' => $r['message']];
        $be->anotarEnvio($clave, array_column($gente, 'codigo'), $e['correos'], $usr);
        return ['status' => 'success', 'n' => $n, 'para' => $e['correos'], 'message' => ($n === 1 ? 'Se envió 1 QR' : 'Se enviaron ' . $n . ' QR') . ' de ' . $e['nombre'] . ' a ' . implode(', ', $e['correos']) . '.'];
    }

    /** CARNETS_CORREO: el PDF de los carnets, adjunto, a los correos elegidos */
    public function enviarCarnets(array $p, array $usr): array {
        if (!self::mandaCarnets($usr)) return ['status' => 'error', 'message' => 'Esta cuenta no manda los carnets de ingreso.'];
        if (($t = $this->topeHora($usr)) !== '') return ['status' => 'error', 'message' => $t];
        [$para, $err] = $this->para($p, $usr);
        if ($err !== '') return ['status' => 'error', 'message' => $err];
        $c = $this->carnets($p, $usr);
        if (isset($c['error'])) return ['status' => 'error', 'message' => $c['error']];
        $gente = $c['gente'];
        $pdf = CarnetsPdf::generar($gente, ($p['orden'] ?? '') === 'empresa' && ($p['quien'] ?? '') !== 'empresa');
        if (isset($pdf['error'])) return ['status' => 'error', 'message' => $pdf['error']];
        $n = count($gente);
        $hoy = date('Y-m-d', ControlAccesos::ahora());
        $asunto = 'Carnets de ingreso' . self::planta() . ' · ' . Tablero::fecha($hoy) . ' (' . $n . ')';
        $lista = '<table cellspacing="0" cellpadding="5" style="border-collapse:collapse;font-size:13px;margin-top:6px">'
               . '<tr style="background:#06407C;color:#ffffff;text-align:left"><th>Carnet</th><th>Nombre</th><th>Empresa</th></tr>';
        foreach (array_slice($gente, 0, 80) as $g) $lista .= '<tr style="border-bottom:1px solid #dfe5ef"><td><b>' . self::h($g['texto']) . '</b></td><td>' . self::h($g['nombre']) . '</td><td>' . self::h($g['empresa']) . '</td></tr>';
        $lista .= '</table>' . ($n > 80 ? '<p style="margin:6px 0 0;color:#5a6072">Y ' . ($n - 80) . ' más (todos vienen en el PDF).</p>' : '');
        $dentro = '<p style="margin:0 0 8px">' . ($n === 1 ? 'Va adjunto 1 carnet de ingreso' : 'Van adjuntos ' . $n . ' carnets de ingreso') . ' para imprimir, recortar y enmicar ('
                . $pdf['hojas'] . ($pdf['hojas'] === 1 ? ' hoja' : ' hojas') . ', frente y reverso).</p>' . $lista
                . '<p style="margin:14px 0 4px"><b>Para imprimirlos:</b></p><ol style="margin:0;padding-left:20px">'
                . '<li>Papel tamaño <b>Carta</b> y escala <b>100 %</b> («Tamaño real»; nunca «Ajustar a la página»).</li>'
                . '<li><b>A doble cara, volteando por el borde largo</b> (así cada reverso queda detrás de su frente).</li>'
                . '<li>Antes de imprimir todas, imprime la primera hoja y mide la raya de arriba: debe medir 5 cm.</li>'
                . '<li>Recorta por las líneas punteadas y enmica.</li></ol>';
        $texto = $asunto . "\n\nVan adjuntos los carnets para imprimir (Carta, 100 %, a doble cara volteando por el borde largo), recortar y enmicar.\n\n"
               . implode("\n", array_map(fn($g) => $g['texto'] . ' · ' . $g['nombre'] . ' · ' . $g['empresa'], array_slice($gente, 0, 200)));
        $html = self::cuerpo('Carnets de ingreso' . self::planta(), $dentro, $usr, mb_substr(trim((string)($p['nota'] ?? '')), 0, 1000));
        $adj = 'Carnets_de_ingreso_' . strtoupper(Planta::clave()) . '_' . $hoy . '.pdf';
        $r = $this->enviar($usr, 'carnets', $para, $asunto, $html, $texto, [[$pdf['ruta'], $adj]], array_column($gente, 'codigo'),
                           ['n' => $n, 'hojas' => $pdf['hojas'], 'quien' => (string)($p['quien'] ?? '')]);
        if (!$r['ok']) return ['status' => 'error', 'message' => $r['message']];
        return ['status' => 'success', 'carnets' => $n, 'hojas' => $pdf['hojas'], 'para' => $para,
                'message' => ($n === 1 ? 'Se envió 1 carnet' : 'Se enviaron ' . $n . ' carnets') . ' (' . $pdf['hojas'] . ($pdf['hojas'] === 1 ? ' hoja' : ' hojas') . ') a ' . implode(', ', $para) . '.'];
    }
}
