<?php
/**
 * El reporte del turno del servicio médico (cuidado 44; medico.html y reportes-medico.html).
 *
 * Pedido del usuario: «necesito que el personal médico pueda subir un reporte muy sencillo que diga cantidad de TA tomadas en el
 * turno, anote la cantidad y adjunte evidencia. La evidencia serán los reportes que ellos llenan a diario. Pueden ser varias hojas
 * o varias fotografías. Y ese reporte lo tiene que ver el administrador de planta.»
 *
 * Al terminar su turno, el servicio médico (perfil MEDICO; también Administración AVBA) manda cuántas tomas de tensión arterial (TA)
 * hizo y la evidencia: las fotos de las hojas que llena a diario o su PDF escaneado, varias. El reporte llega en partes: primero los
 * datos (MED_REPORTE_ENVIAR) y después cada hoja por separado (MED_REPORTE_ARCHIVO, multipart): con poca señal se vuelve a mandar
 * sólo la que no llegó y nada se repite (el reporte, por su uid; cada hoja, por su número). Lo que se queda en el teléfono sin señal
 * se sube con la llave de subida de quien lo llenó (Auth::usuarioDeLlave), aunque después entre otra cuenta.
 *
 * Lo ven el administrador de accesos de la planta y Administración AVBA (MED_REPORTES: todos, con las tomas que el sistema tiene
 * registradas en ese turno y los turnos que no tienen reporte) y quien lo mandó (sólo los suyos). Quien lo mandó lo quita en sus
 * primeras HORAS_QUITAR horas (se equivocó de cantidad o de fotos: lo vuelve a mandar); Administración AVBA, cuando sea.
 *
 * Las hojas viven en uploads/accesos/medico/AAAA/MM/ (cerrada al acceso directo: datos del personal) y se ven por descargar.php
 * (tipo=med_reporte, con su miniatura &m=1). En las dos plantas (cada una con su base): es el mismo servicio médico.
 */
final class ReportesMedico {
    public const CARPETA = 'medico';
    public const MAX_ARCHIVOS = 20;              // hojas o fotos por reporte
    public const MAX_BYTES = 15 * 1048576;       // cada una (un PDF escaneado de varias hojas)
    public const MAX_CANTIDAD = 2000;            // TA en un turno (más es un error de dedo)
    public const DIAS_ATRAS = 7;                 // se reporta un turno de hasta 7 días atrás (el teléfono pudo pasar días sin señal)
    public const HORAS_QUITAR = 18;              // quien lo mandó lo quita en sus primeras 18 h
    public const DIAS_MIOS = 30;                 // lo que ve el servicio médico de lo suyo
    public const MAX_DIAS = 93;                  // el periodo que consulta la planta
    public const LADO_FOTO = 2400;               // px: una hoja escrita a mano se lee bien (la pantalla ya la manda de 2000)
    private const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        // Nacen completas (el hosting no deja ALTER)
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS medico_reportes (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               fecha          DATE         NOT NULL,
               turno          CHAR(1)      NOT NULL,
               cantidad       SMALLINT     NOT NULL DEFAULT 0,
               nota           VARCHAR(500) NOT NULL DEFAULT '',
               esperados      TINYINT      NOT NULL DEFAULT 0,
               creado         DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_turno (fecha, turno),
               KEY idx_usuario (usuario, fecha)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS medico_reportes_archivos (
               id         INT AUTO_INCREMENT PRIMARY KEY,
               reporte_id INT          NOT NULL,
               n          TINYINT      NOT NULL,
               ruta       VARCHAR(255) NOT NULL,
               mini       VARCHAR(255) NOT NULL DEFAULT '',
               tipo       VARCHAR(8)   NOT NULL,
               nombre     VARCHAR(200) NOT NULL DEFAULT '',
               bytes      INT          NOT NULL DEFAULT 0,
               recibido   DATETIME     NOT NULL,
               UNIQUE KEY uk_hoja (reporte_id, n)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /* ── Quién ──────────────────────────────────────────────────────────── */

    /** Quién manda reportes: el servicio médico y Administración AVBA (los mismos que toman la tensión). */
    public static function puedeEnviar(array $usr): bool { return Medico::puedeTomar($usr); }
    /** Quién ve todos: el administrador de accesos de la planta y Administración AVBA. */
    public static function puedeVerTodos(array $usr): bool { return in_array((string)($usr['rol'] ?? ''), ['ADMIN', 'PLANTA'], true); }
    private static function error(string $m): array { return ['status' => 'error', 'message' => $m]; }
    private static function sinPermiso(): array { return self::error('Los reportes del turno del servicio médico los ven el administrador de la planta y Administración AVBA.'); }

    /* ── Turnos (los de la planta: día 05:30–17:30, noche 17:30–05:30) ──── */

    /** [desde, hasta) del turno, como texto «AAAA-MM-DD HH:MM:SS». */
    public static function ventana(string $fecha, string $turno): array {
        $d = ControlAccesos::hora(ControlAccesos::CAMBIO_DIA) . ':00';
        $n = ControlAccesos::hora(ControlAccesos::CAMBIO_NOCHE) . ':00';
        if ($turno === 'D') return [$fecha . ' ' . $d, $fecha . ' ' . $n];
        return [$fecha . ' ' . $n, date('Y-m-d', strtotime($fecha . ' 12:00:00 +1 day')) . ' ' . $d];
    }
    /** «Turno de día del lun 15/12/2026». */
    public static function textoTurno(string $fecha, string $turno): string {
        $t = strtotime($fecha . ' 12:00:00');
        return ($turno === 'D' ? 'Turno de día' : 'Turno de noche') . ' del ' . self::DIAS[(int)date('w', $t)] . ' ' . date('d/m/Y', $t);
    }
    private static function fechaValida(string $f): bool {
        return (bool)preg_match('/^\d{4}-\d{2}-\d{2}$/', $f) && checkdate((int)substr($f, 5, 2), (int)substr($f, 8, 2), (int)substr($f, 0, 4));
    }
    /** '' si se puede reportar ese turno; si no, por qué. */
    private static function problemaTurno(string $fecha, string $turno, int $ahora): string {
        if (!self::fechaValida($fecha) || !in_array($turno, ['D', 'N'], true)) return 'Elige el turno: el día y si fue de día o de noche.';
        if (strtotime(self::ventana($fecha, $turno)[0]) > $ahora) return 'Ese turno todavía no empieza: elige el turno que acabas de terminar.';
        if ($fecha < date('Y-m-d', $ahora - self::DIAS_ATRAS * 86400)) return 'Sólo se reportan los turnos de los últimos ' . self::DIAS_ATRAS . ' días.';
        return '';
    }

    /* ── Mandar el reporte (los datos) ──────────────────────────────────── */

    /**
     * MED_REPORTE_ENVIAR {uid, fecha, turno D|N, cantidad, nota, archivos (cuántas hojas va a mandar), creado (hora del teléfono)}.
     * El mismo uid otra vez responde lo que ya estaba con las hojas que faltan (la cola del teléfono lo reenvía).
     */
    public function enviar(array $p, array $usr): array {
        if (!self::puedeEnviar($usr)) return self::error('Sólo el servicio médico manda el reporte del turno.');
        self::asegurar($this->pdo);
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return self::error('Falta el identificador del reporte.');
        $ya = $this->porUid($uid);
        if ($ya) {
            if (!$this->esSuyo($ya, $usr)) return self::error('Ese reporte es de otra cuenta.');
            return ['status' => 'success', 'ya' => true, 'message' => 'El reporte ya estaba guardado.'] + $this->estadoHojas($ya);
        }
        $ahora = ControlAccesos::ahora();
        $fecha = trim((string)($p['fecha'] ?? ''));
        $turno = strtoupper(trim((string)($p['turno'] ?? '')));
        if (($mal = self::problemaTurno($fecha, $turno, $ahora)) !== '') return self::error($mal);
        $c = trim((string)($p['cantidad'] ?? ''));
        if (!preg_match('/^\d{1,5}$/', $c) || (int)$c > self::MAX_CANTIDAD) return self::error('Escribe cuántas tomas de tensión arterial (TA) hiciste en el turno: un número de 0 a ' . self::MAX_CANTIDAD . '.');
        $cantidad = (int)$c;
        $n = (int)($p['archivos'] ?? 0);
        if ($n < 0 || $n > self::MAX_ARCHIVOS) return self::error('Son ' . self::MAX_ARCHIVOS . ' fotos u hojas a lo más por reporte.');
        if ($cantidad > 0 && $n < 1) return self::error('Adjunta la evidencia: la foto de las hojas del turno (o su PDF).');
        $nota = textoLibre($p['nota'] ?? '', 500);
        $cre = (string)($p['creado'] ?? '');
        $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $cre) ? strtotime($cre) : false;
        $creado = date('Y-m-d H:i:s', $t !== false && $t <= $ahora + 15 * 60 && $t >= $ahora - (self::DIAS_ATRAS + 1) * 86400 ? $t : $ahora);
        try {
            $this->pdo->prepare("INSERT INTO medico_reportes (uid, fecha, turno, cantidad, nota, esperados, creado, recibido, usuario, usuario_nombre)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                      ->execute([$uid, $fecha, $turno, $cantidad, $nota, $n, $creado, date('Y-m-d H:i:s', $ahora),
                                 (string)($usr['usuario'] ?? ''), (string)(($usr['nombre'] ?? '') ?: ($usr['usuario'] ?? ''))]);
        } catch (\PDOException $e) {
            if ($e->getCode() !== '23000') throw $e;               // llegó dos veces a la vez: el otro ya lo guardó
            $ya = $this->porUid($uid);
            if (!$ya || !$this->esSuyo($ya, $usr)) return self::error('Ese reporte es de otra cuenta.');
            return ['status' => 'success', 'ya' => true, 'message' => 'El reporte ya estaba guardado.'] + $this->estadoHojas($ya);
        }
        $r = $this->porUid($uid);
        return ['status' => 'success', 'message' => self::textoTurno($fecha, $turno) . ': ' . $cantidad . ' TA' . ($n ? ' · ' . $n . ($n === 1 ? ' hoja' : ' hojas') : '') . '.']
               + $this->estadoHojas($r);
    }

    private function porUid(string $uid): ?array {
        $st = $this->pdo->prepare("SELECT * FROM medico_reportes WHERE uid = ?");
        $st->execute([$uid]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** Lo mandó esta cuenta (Administración AVBA puede completar cualquiera). */
    private function esSuyo(array $r, array $usr): bool {
        return (string)$r['usuario'] === (string)($usr['usuario'] ?? '') || ($usr['rol'] ?? '') === 'ADMIN';
    }
    /** {id, uid, esperados, recibidos, faltan [n…], completo} */
    private function estadoHojas(array $r): array {
        $st = $this->pdo->prepare("SELECT n FROM medico_reportes_archivos WHERE reporte_id = ?");
        $st->execute([(int)$r['id']]);
        $hay = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
        $faltan = array_values(array_diff(range(1, max(1, (int)$r['esperados'])), $hay));
        if ((int)$r['esperados'] === 0) $faltan = [];
        return ['id' => (int)$r['id'], 'uid' => (string)$r['uid'], 'esperados' => (int)$r['esperados'], 'recibidos' => count($hay),
                'faltan' => $faltan, 'completo' => !$faltan];
    }

    /* ── Cada hoja de la evidencia ──────────────────────────────────────── */

    /** Lo más que puede pesar una hoja: MAX_BYTES o lo que deje subir el PHP del servidor (upload_max_filesize, post_max_size). */
    public static function maxBytes(): int {
        $b = self::MAX_BYTES;
        foreach (['upload_max_filesize', 'post_max_size'] as $k) {
            $v = trim((string)ini_get($k));
            if ($v === '' || !preg_match('/^(\d+)\s*([KMG]?)/i', $v, $m) || (int)$m[1] <= 0) continue;
            $x = (int)$m[1] * ['' => 1, 'K' => 1024, 'M' => 1048576, 'G' => 1073741824][strtoupper($m[2])];
            if ($k === 'post_max_size') $x -= 65536;              // lo demás de la petición
            $b = min($b, max(1, $x));
        }
        return $b;
    }
    private static function mb(int $b): string { return rtrim(rtrim(number_format($b / 1048576, 1, '.', ''), '0'), '.') . ' MB'; }

    /** El archivo: PDF o foto (JPG, PNG o WEBP), hasta maxBytes(). [tipo, ''] o ['', el mensaje del error]. */
    private static function revisar(array $a): array {
        $err = (int)($a['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_NO_FILE) return ['', 'Falta la foto o la hoja.'];
        if (in_array($err, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || (int)($a['size'] ?? 0) > self::maxBytes())
            return ['', 'Esa hoja pesa demasiado (máximo ' . self::mb(self::maxBytes()) . ').'];
        if ($err !== UPLOAD_ERR_OK || empty($a['tmp_name']) || !is_file($a['tmp_name'])) return ['', 'No llegó completa la hoja: se vuelve a mandar.'];
        $ini = (string)@file_get_contents($a['tmp_name'], false, null, 0, 1024);
        if (strpos($ini, '%PDF-') !== false) return ['pdf', ''];
        $info = @getimagesize($a['tmp_name']);
        $tipos = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
        if ($info && isset($tipos[$info[2]])) return [$tipos[$info[2]], ''];
        return ['', 'La evidencia tiene que ser una foto (JPG, PNG o WEBP) o un PDF.'];
    }

    /** MED_REPORTE_ARCHIVO (multipart) {uid (del reporte), n (1…)} con el archivo «archivo». */
    public function archivo(array $p, array $a, array $usr): array {
        if (!self::puedeEnviar($usr)) return self::error('Sólo el servicio médico manda el reporte del turno.');
        self::asegurar($this->pdo);
        $r = $this->porUid((string)($p['uid'] ?? ''));
        if (!$r) return self::error('Primero se manda el reporte y después sus hojas.');
        if (!$this->esSuyo($r, $usr)) return self::error('Ese reporte es de otra cuenta.');
        $n = (int)($p['n'] ?? 0);
        if ($n < 1 || $n > (int)$r['esperados']) return self::error('Ese reporte trae ' . (int)$r['esperados'] . ((int)$r['esperados'] === 1 ? ' hoja.' : ' hojas.'));
        $st = $this->pdo->prepare("SELECT id FROM medico_reportes_archivos WHERE reporte_id = ? AND n = ?");
        $st->execute([(int)$r['id'], $n]);
        if ($st->fetchColumn()) return ['status' => 'success', 'n' => $n, 'ya' => true, 'message' => 'Esa hoja ya estaba guardada.'] + $this->estadoHojas($r);
        [$tipo, $mal] = self::revisar($a);
        if ($mal !== '') return self::error($mal);

        ControlAccesos::protegerCarpeta();
        $sub = self::CARPETA . '/' . substr((string)$r['fecha'], 0, 4) . '/' . substr((string)$r['fecha'], 5, 2) . '/';
        $dir = ControlAccesos::carpeta() . $sub;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return self::error('No se pudo guardar la hoja en el servidor.');
        $base = (int)$r['id'] . '_' . $n . '_' . bin2hex(random_bytes(6));
        $archivo = ''; $mini = '';
        if ($tipo !== 'pdf') {
            // Una foto muy grande se achica (la pantalla ya la manda de 2000 px: ésa se guarda tal cual) y lleva su miniatura
            $info = @getimagesize($a['tmp_name']);
            if (max((int)($info[0] ?? 0), (int)($info[1] ?? 0)) > self::LADO_FOTO || (int)($a['size'] ?? 0) > 4 * 1048576) {
                $hecho = comprimirImagen($a['tmp_name'], $dir . $base . '.jpg', self::LADO_FOTO, self::LADO_FOTO, 82);
                if ($hecho) { $archivo = $hecho; $tipo = str_ends_with($hecho, '.png') ? 'png' : 'jpg'; }
            }
            $m = comprimirImagen($a['tmp_name'], $dir . $base . '_m.jpg', 360, 360, 70);
            if ($m) $mini = $sub . $m;
        }
        if ($archivo === '') {
            $archivo = $base . '.' . $tipo;
            if (!@move_uploaded_file($a['tmp_name'], $dir . $archivo) && !@copy($a['tmp_name'], $dir . $archivo)) {
                if ($mini !== '') @unlink(ControlAccesos::carpeta() . $mini);
                return self::error('No se pudo guardar la hoja en el servidor.');
            }
        }
        $original = mb_substr((string)preg_replace('/[^\w.\- áéíóúÁÉÍÓÚñÑ()]/u', '_', basename((string)($a['name'] ?? ''))), 0, 200);
        try {
            $this->pdo->prepare("INSERT INTO medico_reportes_archivos (reporte_id, n, ruta, mini, tipo, nombre, bytes, recibido) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                      ->execute([(int)$r['id'], $n, $sub . $archivo, $mini, $tipo, $original, (int)@filesize($dir . $archivo), date('Y-m-d H:i:s', ControlAccesos::ahora())]);
        } catch (\PDOException $e) {
            @unlink($dir . $archivo);
            if ($mini !== '') @unlink(ControlAccesos::carpeta() . $mini);
            if ($e->getCode() !== '23000') throw $e;               // llegó dos veces a la vez: la otra ya quedó
            return ['status' => 'success', 'n' => $n, 'ya' => true, 'message' => 'Esa hoja ya estaba guardada.'] + $this->estadoHojas($r);
        }
        $e = $this->estadoHojas($r);
        return ['status' => 'success', 'n' => $n, 'message' => $e['completo'] ? 'Reporte completo: llegaron sus ' . $e['esperados'] . ($e['esperados'] === 1 ? ' hoja.' : ' hojas.')
                                                                               : 'Hoja ' . $n . ' guardada.'] + $e;
    }

    /* ── Consultar ──────────────────────────────────────────────────────── */

    /**
     * MED_REPORTES. El administrador de la planta y Administración AVBA: todos los de {desde, hasta} (por omisión, los últimos 7
     * días; a lo más MAX_DIAS) y {turno} (D | N | todos), con las tomas que el sistema tiene registradas en cada turno y los turnos
     * que ya terminaron sin reporte. El servicio médico: sólo los suyos de los últimos DIAS_MIOS días.
     */
    public function listar(array $p, array $usr): array {
        $todos = self::puedeVerTodos($usr);
        if (!$todos && !Medico::esMedico($usr)) return self::sinPermiso();
        self::asegurar($this->pdo);
        $ahora = ControlAccesos::ahora();
        $hoy = date('Y-m-d', $ahora);
        $turno = strtoupper(trim((string)($p['turno'] ?? '')));
        if (!in_array($turno, ['D', 'N'], true)) $turno = '';
        if ($todos) {
            $hasta = trim((string)($p['hasta'] ?? ''));
            $desde = trim((string)($p['desde'] ?? ''));
            if (!self::fechaValida($hasta) || $hasta > $hoy) $hasta = $hoy;
            if (!self::fechaValida($desde)) $desde = date('Y-m-d', strtotime($hasta . ' 12:00:00 -6 days'));
            if ($desde > $hasta) [$desde, $hasta] = [$hasta, $desde];
            if ((strtotime($hasta) - strtotime($desde)) / 86400 >= self::MAX_DIAS) $desde = date('Y-m-d', strtotime($hasta . ' 12:00:00 -' . (self::MAX_DIAS - 1) . ' days'));
            $sql = "SELECT * FROM medico_reportes WHERE fecha BETWEEN ? AND ?" . ($turno !== '' ? " AND turno = ?" : '') . " ORDER BY fecha DESC, turno DESC, recibido DESC, id DESC";
            $args = $turno !== '' ? [$desde, $hasta, $turno] : [$desde, $hasta];
        } else {
            $desde = date('Y-m-d', $ahora - self::DIAS_MIOS * 86400); $hasta = $hoy;
            $sql = "SELECT * FROM medico_reportes WHERE usuario = ? AND fecha >= ? ORDER BY fecha DESC, turno DESC, recibido DESC, id DESC LIMIT 200";
            $args = [(string)($usr['usuario'] ?? ''), $desde];
        }
        $st = $this->pdo->prepare($sql);
        $st->execute($args);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $hojas = [];
        if ($filas) {
            $ids = array_map(fn($f) => (int)$f['id'], $filas);
            $q = $this->pdo->prepare("SELECT id, reporte_id, n, tipo, nombre, bytes, mini FROM medico_reportes_archivos WHERE reporte_id IN (" . implode(',', array_fill(0, count($ids), '?')) . ") ORDER BY reporte_id, n");
            $q->execute($ids);
            foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $h)
                $hojas[(int)$h['reporte_id']][] = ['id' => (int)$h['id'], 'n' => (int)$h['n'], 'tipo' => (string)$h['tipo'], 'nombre' => (string)$h['nombre'],
                                                   'bytes' => (int)$h['bytes'], 'mini' => (string)$h['mini'] !== ''];
        }
        // Las tomas que el sistema tiene en cada turno (sólo para la planta): de los turnos de los reportes y del periodo, en una consulta
        $tomas = [];
        if ($todos) {
            $fechas = array_map(fn($f) => (string)$f['fecha'], $filas);
            $tomas = $this->tomasPorTurno($fechas ? min($desde, min($fechas)) : $desde, $fechas ? max($hasta, max($fechas)) : $hasta);
        }
        $reportes = [];
        $ta = 0; $nHojas = 0;
        foreach ($filas as $f) {
            $id = (int)$f['id'];
            $arch = $hojas[$id] ?? [];
            $k = $f['fecha'] . $f['turno'];
            $edad = $ahora - strtotime((string)$f['recibido']);
            $propio = (string)$f['usuario'] === (string)($usr['usuario'] ?? '');
            $reportes[] = ['id' => $id, 'uid' => (string)$f['uid'], 'fecha' => (string)$f['fecha'], 'turno' => (string)$f['turno'],
                           'turno_texto' => self::textoTurno((string)$f['fecha'], (string)$f['turno']), 'cantidad' => (int)$f['cantidad'],
                           'nota' => (string)$f['nota'], 'creado' => (string)$f['creado'], 'recibido' => (string)$f['recibido'],
                           'reporto' => (string)$f['usuario_nombre'], 'propio' => $propio,
                           'esperados' => (int)$f['esperados'], 'recibidos' => count($arch), 'completo' => count($arch) >= (int)$f['esperados'],
                           'archivos' => $arch,
                           'puede_quitar' => ($usr['rol'] ?? '') === 'ADMIN' || ($propio && $edad <= self::HORAS_QUITAR * 3600 && empty($usr['vista_previa']))]
                          + ($todos ? ['tomas_sistema' => $tomas[$k] ?? 0] : []);
            $ta += (int)$f['cantidad']; $nHojas += count($arch);
        }
        $resp = ['status' => 'success', 'todos' => $todos, 'desde' => $desde, 'hasta' => $hasta, 'turno' => $turno, 'ahora' => date('Y-m-d H:i:s', $ahora),
                 'reportes' => $reportes, 'totales' => ['reportes' => count($reportes), 'ta' => $ta, 'hojas' => $nHojas],
                 'horas_quitar' => self::HORAS_QUITAR, 'max_archivos' => self::MAX_ARCHIVOS, 'dias_atras' => self::DIAS_ATRAS, 'max_bytes' => self::maxBytes()];
        if ($todos) $resp['sin_reporte'] = $this->sinReporte($desde, $hasta, $turno, $reportes, $ahora, $tomas);
        return $resp;
    }

    /** El turno de una hora «AAAA-MM-DD HH:MM:SS»: «AAAA-MM-DDD» o «AAAA-MM-DDN» (la noche lleva el día en que empezó). */
    public static function turnoDe(string $cuando): string {
        $m = (int)substr($cuando, 11, 2) * 60 + (int)substr($cuando, 14, 2);
        $f = substr($cuando, 0, 10);
        if ($m >= ControlAccesos::CAMBIO_DIA && $m < ControlAccesos::CAMBIO_NOCHE) return $f . 'D';
        if ($m >= ControlAccesos::CAMBIO_NOCHE) return $f . 'N';
        return date('Y-m-d', strtotime($f . ' 12:00:00 -1 day')) . 'N';
    }
    /**
     * Cuántas tomas de tensión arterial tiene registradas el sistema (las de medico.html; sin los periodos omitidos) en cada turno de
     * los días {desde…hasta}: [«AAAA-MM-DDD» => n]. Una sola consulta (con el índice de la fecha) y se reparten aquí.
     */
    private function tomasPorTurno(string $desde, string $hasta): array {
        Medico::asegurar($this->pdo);
        [$a] = self::ventana($desde, 'D');
        [, $b] = self::ventana($hasta, 'N');
        $st = $this->pdo->prepare("SELECT capturado FROM medico_tomas WHERE fecha BETWEEN ? AND ? AND capturado >= ? AND capturado < ? AND " . Omitidos::fuera($this->pdo));
        $st->execute([$desde, substr($b, 0, 10), $a, $b]);
        $n = [];
        while (($c = $st->fetchColumn()) !== false) { $k = self::turnoDe((string)$c); $n[$k] = ($n[$k] ?? 0) + 1; }
        return $n;
    }

    /** Los turnos del periodo que ya terminaron y no tienen reporte (el más reciente primero). */
    private function sinReporte(string $desde, string $hasta, string $turno, array $reportes, int $ahora, array $tomas): array {
        $hay = [];
        foreach ($reportes as $r) $hay[$r['fecha'] . $r['turno']] = true;
        $sin = [];
        for ($d = $hasta; $d >= $desde; $d = date('Y-m-d', strtotime($d . ' 12:00:00 -1 day'))) {
            foreach (['N', 'D'] as $t) {
                if ($turno !== '' && $t !== $turno) continue;
                if (isset($hay[$d . $t]) || strtotime(self::ventana($d, $t)[1]) > $ahora) continue;
                $sin[] = ['fecha' => $d, 'turno' => $t, 'texto' => self::textoTurno($d, $t), 'tomas_sistema' => $tomas[$d . $t] ?? 0];
            }
        }
        return $sin;
    }

    /* ── Quitar ──────────────────────────────────────────────────────────── */

    /** MED_REPORTE_QUITAR {uid}: quien lo mandó en sus primeras HORAS_QUITAR horas, o Administración AVBA. Se borra con sus hojas. */
    public function quitar(array $p, array $usr): array {
        self::asegurar($this->pdo);
        $r = $this->porUid((string)($p['uid'] ?? ''));
        if (!$r) return ['status' => 'success', 'ya' => true, 'message' => 'Ese reporte ya no está.'];
        $admin = ($usr['rol'] ?? '') === 'ADMIN';
        $propio = (string)$r['usuario'] === (string)($usr['usuario'] ?? '');
        if (!$admin && !($propio && self::puedeEnviar($usr))) return self::error('Ese reporte lo quita quien lo mandó o Administración AVBA.');
        if (!$admin && ControlAccesos::ahora() - strtotime((string)$r['recibido']) > self::HORAS_QUITAR * 3600)
            return self::error('Pasaron más de ' . self::HORAS_QUITAR . ' horas: para quitarlo, pídeselo a Administración AVBA.');
        $st = $this->pdo->prepare("SELECT ruta, mini FROM medico_reportes_archivos WHERE reporte_id = ?");
        $st->execute([(int)$r['id']]);
        $base = ControlAccesos::carpeta();
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $h)
            foreach ([(string)$h['ruta'], (string)$h['mini']] as $rel)
                if ($rel !== '' && strpos($rel, '..') === false && strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) === 0) @unlink($base . $rel);
        $this->pdo->prepare("DELETE FROM medico_reportes_archivos WHERE reporte_id = ?")->execute([(int)$r['id']]);
        $this->pdo->prepare("DELETE FROM medico_reportes WHERE id = ?")->execute([(int)$r['id']]);
        return ['status' => 'success', 'message' => 'Se quitó el reporte (' . self::textoTurno((string)$r['fecha'], (string)$r['turno']) . ', ' . (int)$r['cantidad'] . ' TA).'];
    }

    /* ── La hoja, para descargar.php ─────────────────────────────────────── */

    /**
     * La ruta de una hoja (o su miniatura): el administrador de la planta y Administración AVBA, cualquiera; el servicio médico, las
     * de sus reportes. [ruta absoluta, tipo (jpg | png | webp | pdf), nombre para el navegador] o null.
     */
    public static function rutaArchivo(PDO $pdo, int $id, bool $mini, array $usr): ?array {
        if (!self::puedeVerTodos($usr) && !Medico::esMedico($usr)) return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT a.ruta, a.mini, a.tipo, a.n, r.fecha, r.turno, r.usuario FROM medico_reportes_archivos a
                              JOIN medico_reportes r ON r.id = a.reporte_id WHERE a.id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        if (!self::puedeVerTodos($usr) && (string)$f['usuario'] !== (string)($usr['usuario'] ?? '')) return null;
        $rel = $mini && (string)$f['mini'] !== '' ? (string)$f['mini'] : (string)$f['ruta'];
        if ($rel === '' || strpos($rel, '..') !== false || strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) !== 0) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        if (!is_file($abs)) return null;
        $tipo = $mini && (string)$f['mini'] !== '' ? (str_ends_with($rel, '.png') ? 'png' : 'jpg') : (string)$f['tipo'];
        return [$abs, $tipo, 'REPORTE_MEDICO_' . $f['fecha'] . '_' . ($f['turno'] === 'D' ? 'DIA' : 'NOCHE') . '_' . $f['n'] . '.' . $tipo];
    }
}
