<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — copia automática de la base del personal desde Drive

   Pedido del usuario: «Tengo una base de datos que está en Drive. Esa la actualiza el cliente todos los días. Necesito
   que se verifique cada hora, se descargue una copia y se actualice lo de nosotros… Nosotros sólo vamos a consultar.»

   Sólo la cuenta de Google que tiene acceso al archivo puede leerlo. Por eso el trabajo lo hace un script de Google
   (Apps Script) de esa cuenta, con permiso de SÓLO LECTURA en Drive (lo arma personal.html con la clave y la dirección
   de esta planta): cada hora revisa el archivo y, si el cliente lo cambió, manda una copia aquí (acción DRIVE_COPIA, sin
   sesión, con la clave que da Administración AVBA en Personal y permisos); si no cambió, sólo avisa que lo revisó. Aquí:
     - cada copia distinta se guarda (uploads/accesos/drive/, cerrada al acceso directo; DIAS_COPIAS días) y queda anotada
       en personal_drive con lo que pasó;
     - se carga a la base con las MISMAS reglas de «Cargar Excel» (Personal::importar), pero sola sólo lo seguro
       (solo_seguro): personas nuevas y cambios de empresa o cargo. Un cambio de nombre o de ID, un ID que no parece de
       credencial y (con IDs automáticos, CDU) un nombre parecido al de alguien de la base o el mismo nombre dos veces se
       dejan para revisar. Una carga de golpe no se hace sola: la base vacía (la primera carga) o demasiadas personas nuevas
       a la vez (¿se movieron las columnas del archivo?);
     - Administración o la planta revisan lo que quedó con «Revisar y cargar» (la revisión de siempre de «Cargar Excel»,
       con esa copia) y pueden bajar cada copia.
   Como «Cargar Excel», no se quita a nadie de la base.
   (TMZ, cuidado 54) Si el archivo es la base por empresa, el script lo revisa cada 5 minutos y se aplica completo (BaseEmpresas::cargar).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Personal.php';

final class CopiaDrive {
    /** Días que se guardan las copias (después se borra el archivo; el renglón queda como historial). */
    public const DIAS_COPIAS = 14;
    /** El archivo más grande que se acepta (la base del cliente pesa unos cientos de KB). */
    public const MAX_BYTES = 15 * 1024 * 1024;
    /** Una carga de golpe no se hace sola: más personas nuevas que esto (o que esa parte de la base) se revisan antes. */
    public const NUEVOS_MIN = 30;
    public const NUEVOS_PARTE = 0.10;
    /** Sin noticias del script en estas horas, la pantalla avisa que algo pasa (lo normal: cada hora). */
    public const HORAS_SIN_NOTICIAS = 3;
    /** Quien carga, en el historial de la base («actualizado por»). */
    public const QUIEN = 'COPIA AUTOMATICA DE DRIVE';

    private PDO $pdo;

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        Personal::asegurarTablas($pdo);                                  // ca_ajustes y la base
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_drive (
               id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
               recibido    DATETIME     NOT NULL,
               archivo     VARCHAR(120) NOT NULL DEFAULT '',
               nombre      VARCHAR(255) NOT NULL DEFAULT '',
               modificado  VARCHAR(40)  NOT NULL DEFAULT '',
               bytes       INT UNSIGNED NOT NULL DEFAULT 0,
               huella      CHAR(64)     NOT NULL DEFAULT '',
               resultado   VARCHAR(20)  NOT NULL DEFAULT '',
               resumen     MEDIUMTEXT   NULL,
               cargada     DATETIME     NULL,
               cargada_por VARCHAR(150) NOT NULL DEFAULT '',
               KEY k_recibido (recibido)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    private function ajuste(string $k): string {
        $st = $this->pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?");
        $st->execute([$k]);
        return (string)($st->fetchColumn() ?: '');
    }
    private function poner(string $k, string $v): void {
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")
                  ->execute([$k, mb_substr($v, 0, 255)]);
    }
    private static function ahoraTexto(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    public static function carpeta(): string { return ControlAccesos::carpeta() . 'drive/'; }

    /* ── Lo que manda el script de Google (sin sesión, con la clave) ─────────── */

    /**
     * Cada hora: {clave, nombre, modificado} y, si el archivo cambió desde la última copia que llegó bien, el archivo
     * (`archivo`, .xlsx o .csv). Responde `recibido` (llegó el archivo), `resultado` y un mensaje para el registro del script.
     */
    public function recibir(array $p, array $archivo): array {
        $guardada = $this->ajuste('drive_clave');
        $clave = trim((string)($p['clave'] ?? ''));
        if ($guardada === '' || $clave === '' || !hash_equals($guardada, hash('sha256', $clave))) {
            usleep(400000);                                              // frena a quien quiera adivinar la clave
            return ['status' => 'error', 'codigo' => 'CLAVE',
                    'message' => 'La clave no es la de esta planta (o la cambiaron): copia el script otra vez desde Personal y permisos → Copia automática desde Drive.'];
        }
        if ($this->ajuste('drive_pausa') === '1') {
            // No es una falla (Google no manda correos por ella): no se recibe nada y el script lo vuelve a mandar al reanudar
            $this->poner('drive_revisado', self::ahoraTexto());
            return ['status' => 'success', 'pausa' => true, 'recibido' => false, 'message' => 'La copia automática está en pausa en la plataforma: no se recibió nada.'];
        }
        $this->poner('drive_revisado', self::ahoraTexto());
        $mod = substr((string)preg_replace('/[^0-9TZ:.+-]/', '', (string)($p['modificado'] ?? '')), 0, 40);
        if ($mod !== '') $this->poner('drive_modificado', $mod);
        $nombre = trim((string)preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string)($p['nombre'] ?? '')));
        if ($nombre !== '') $this->poner('drive_nombre', mb_substr($nombre, 0, 200));
        $err = (int)($archivo['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_NO_FILE) return ['status' => 'success', 'recibido' => false, 'message' => 'Revisado: el archivo no ha cambiado.'];
        // Un error del envío no es «sin cambios»: el script falla con el motivo y lo vuelve a mandar en la siguiente revisión
        if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) return ['status' => 'error', 'message' => 'El archivo pesa más de lo que acepta el servidor.'];
        if ($err !== UPLOAD_ERR_OK || empty($archivo['tmp_name'])) return ['status' => 'error', 'message' => 'El archivo no llegó completo: se vuelve a intentar en la siguiente revisión.'];
        if ((int)($archivo['size'] ?? 0) > self::MAX_BYTES) return ['status' => 'error', 'message' => 'El archivo pesa más de 15 MB: no se aceptó.'];
        $tmp = (string)$archivo['tmp_name'];
        $ext = preg_match('/\.csv$/i', (string)($archivo['name'] ?? '')) ? 'csv' : 'xlsx';
        $huella = (string)hash_file('sha256', $tmp);
        // La misma copia otra vez (el script no supo que ya había llegado): nada nuevo
        $ult = $this->pdo->query("SELECT id, recibido, huella, resultado FROM personal_drive ORDER BY id DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if ($ult && hash_equals((string)$ult['huella'], $huella)) {
            return ['status' => 'success', 'recibido' => true, 'igual' => true, 'resultado' => (string)$ult['resultado'],
                    'message' => 'Es la misma copia que llegó el ' . self::fecha((string)$ult['recibido']) . ': no hay nada nuevo.'];
        }
        ControlAccesos::protegerCarpeta();
        $dir = self::carpeta();
        if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) return ['status' => 'error', 'message' => 'El servidor no pudo guardar la copia.'];
        $ahora = self::ahoraTexto();
        $nom = 'BASE_DRIVE_' . str_replace([' ', ':'], ['_', ''], $ahora) . '_' . substr($huella, 0, 12) . '.' . $ext;
        if (!(is_uploaded_file($tmp) ? @move_uploaded_file($tmp, $dir . $nom) : @copy($tmp, $dir . $nom))) {
            return ['status' => 'error', 'message' => 'El servidor no pudo guardar la copia.'];
        }
        @chmod($dir . $nom, 0640);
        $this->pdo->prepare("INSERT INTO personal_drive (recibido, archivo, nombre, modificado, bytes, huella, resultado) VALUES (?, ?, ?, ?, ?, ?, 'recibida')")
                  ->execute([$ahora, $nom, mb_substr($nombre, 0, 250), $mod, (int)filesize($dir . $nom), $huella]);
        $id = (int)$this->pdo->lastInsertId();
        $r = $this->procesar($id);
        $this->limpiar();
        return ['status' => 'success', 'recibido' => true, 'resultado' => $r['resultado'], 'message' => $r['mensaje']];
    }

    /**
     * Carga una copia como «Cargar Excel», sola sólo lo seguro (ver arriba). Deja en su renglón el resultado:
     * cargada (todo lo que traía de nuevo ya está), revisar (se cargó lo seguro y quedó algo por revisar),
     * retenida (no se cargó nada: una carga de golpe) o error (no se pudo leer).
     */
    public function procesar(int $id): array {
        $c = self::copia($this->pdo, $id);
        if (!$c) return ['resultado' => 'error', 'mensaje' => 'La copia ya no está en el servidor.'];
        $per = new Personal($this->pdo);
        $usr = ['id' => 0, 'rol' => 'ADMIN', 'usuario' => 'drive', 'nombre' => self::QUIEN];
        $arch = ['tmp_name' => $c['ruta'], 'name' => $c['archivo'], 'error' => UPLOAD_ERR_OK, 'size' => (int)@filesize($c['ruta'])];
        try {
            // (TMZ, cuidado 54) la base por empresa de la planta: manda completa (también quién ya no viene y quién no es apto)
            if (BaseEmpresas::disponible() && ($filas = BaseEmpresas::filasDe($c['ruta'], $c['archivo'])) !== null) {
                $b = (new BaseEmpresas($this->pdo))->cargar($filas, BaseEmpresas::QUIEN);
                return $this->resultado($id, $b['resultado'], $b['cifras'] + ['mensaje' => $b['mensaje'], 'avisos' => array_slice($b['avisos'], 0, 60), 'por_empresa' => true]);
            }
            if (($no = Personal::sinCarga()) !== '') return $this->resultado($id, 'error', ['mensaje' => 'No se cargó nada. ' . $no]);       // (LAL, cuidado 61)
            $rev = $per->importar(['modo' => 'revisar'], $arch, $usr);
            if (($rev['status'] ?? '') !== 'success') return $this->resultado($id, 'error', ['mensaje' => !empty($rev['necesita_columnas'])
                ? 'No se pudo leer: no encontré las columnas del ID y del nombre. Elígelas con «Revisar y cargar».'
                : 'No se pudo leer: ' . ($rev['message'] ?? 'el archivo no se entiende.')]);
            $enBase = (int)($rev['en_base'] ?? 0);
            $nuevos = (int)($rev['cuenta']['nuevos'] ?? 0);
            $limite = max(self::NUEVOS_MIN, (int)ceil($enBase * self::NUEVOS_PARTE));
            $cifras = ['renglones' => (int)($rev['renglones'] ?? 0), 'nuevos' => $nuevos, 'cambian' => (int)($rev['cuenta']['cambian'] ?? 0),
                       'iguales' => (int)($rev['cuenta']['iguales'] ?? 0), 'problemas' => (int)($rev['total_problemas'] ?? 0), 'en_base' => $enBase];
            if ($enBase === 0) {
                return $this->resultado($id, 'retenida', $cifras + ['mensaje' => 'La base de esta planta está vacía: la primera carga se revisa a mano («Revisar y cargar»).']);
            }
            // (regla sharepoint, CDU) un Excel guardado antes que el último que se cargó regresaría la base (también el IMSS y el SUA)
            if (!empty($rev['excel_mas_viejo'])) {
                return $this->resultado($id, 'retenida', $cifras + ['mensaje' => 'Es un archivo más viejo (se guardó el ' . self::fecha((string)$rev['excel_guardado'])
                    . ') que el último que se cargó (del ' . self::fecha((string)$rev['excel_mas_viejo']) . '): revísalo antes de cargarlo («Revisar y cargar»).']);
            }
            // (CDU, IDs fijos) la hoja ordenada o con renglones movidos: los números del carnet cambiaron de persona (Personal::importar)
            // (CDU, varias hojas) una hoja que trae a las mismas personas que otra: se copió una encima de la otra (Personal::hojasIguales)
            if (!empty($rev['hojas_iguales'])) {
                return $this->resultado($id, 'retenida', $cifras + ['mensaje' => (string)$rev['hojas_iguales'][0]['mensaje'] . ' (No se cargó nada.)']);
            }
            if (!empty($rev['hoja_reordenada'])) {
                return $this->resultado($id, 'retenida', $cifras + ['mensaje' => (string)$rev['hoja_reordenada']['mensaje'] . ' (No se cargó nada.)']);
            }
            if ($nuevos > $limite) {
                return $this->resultado($id, 'retenida', $cifras + ['mensaje' => 'Trae ' . $nuevos . ' personas nuevas de golpe (más de ' . $limite . '): revísala antes de cargarla; puede que el archivo haya cambiado de columnas.']);
            }
            // Los requisitos de ingreso (inducción, examen médico, cursos) cambian casi a diario aunque la gente sea la misma
            $cifras['requisitos'] = (int)($rev['requisitos']['cambian'] ?? 0);
            // (CDU, IDs fijos) los renglones con un ID que ya es de otra persona no se cargan: aunque no haya nada más, se aplica
            // para que queden «por revisar» en la tarjeta (si no, diría «Sin nada nuevo»)
            $cifras['otra_persona'] = (int)($rev['ids_otra_persona'] ?? 0);
            // (CDU, la base de ingreso) quienes ya no vienen y se marcan solos «no viene en la última base» (Personal::importar)
            $cifras['no_vienen'] = !empty($rev['no_vienen']['se_marcan']) ? (int)($rev['no_vienen']['por_marcar'] ?? 0) : 0;
            if (!$nuevos && !$cifras['cambian'] && !$cifras['requisitos'] && !$cifras['otra_persona'] && !$cifras['no_vienen']) {
                return $this->resultado($id, 'cargada', $cifras + ['cargados' => 0, 'actualizados' => 0, 'mensaje' => 'Sin nada nuevo: la base ya estaba igual que el archivo.']);
            }
            $ap = $per->importar(['modo' => 'aplicar', 'solo_seguro' => 1], $arch, $usr);
            if (($ap['status'] ?? '') !== 'success') return $this->resultado($id, 'error', $cifras + ['mensaje' => 'No se pudo cargar: ' . ($ap['message'] ?? '')]);
            $ret = $ap['retenidos'] ?? [];
            $hecho = $ap['aplicados'] ?? ['nuevos' => 0, 'actualizados' => 0];
            $partes = [];
            if ($hecho['nuevos']) $partes[] = $hecho['nuevos'] . ($hecho['nuevos'] === 1 ? ' persona nueva' : ' personas nuevas');
            if ($hecho['actualizados']) $partes[] = $hecho['actualizados'] . ($hecho['actualizados'] === 1 ? ' con cambio de empresa o cargo' : ' con cambios de empresa o cargo');
            if (!empty($hecho['requisitos'])) $partes[] = $hecho['requisitos'] . ($hecho['requisitos'] === 1 ? ' con sus requisitos de ingreso al día' : ' con sus requisitos de ingreso al día');
            if ($cifras['no_vienen']) $partes[] = $cifras['no_vienen'] . ($cifras['no_vienen'] === 1 ? ' que ya no viene (la caseta lo avisa en amarillo)' : ' que ya no vienen (la caseta lo avisa en amarillo)');
            $ids = $ap['ids_asignados'] ?? [];
            $msg = ($partes ? 'Se cargó sola: ' . implode(' y ', $partes) . '.' : 'No se cargó nada solo.')
                 . ($ids ? ' IDs nuevos: ' . (count($ids) === 1 ? 'el ' . $ids[0] : 'del ' . $ids[0] . ' al ' . end($ids)) . '.' : '')
                 . ($ret ? (count($ret) === 1 ? ' Queda 1' : ' Quedan ' . count($ret)) . ' por revisar (' . self::motivosCortos($ret) . '): «Revisar y cargar».' : '');
            return $this->resultado($id, $ret ? 'revisar' : 'cargada', $cifras + ['cargados' => (int)$hecho['nuevos'], 'actualizados' => (int)$hecho['actualizados'],
                                    'ids_asignados' => $ids, 'retenidos' => array_slice($ret, 0, 60), 'total_retenidos' => count($ret), 'mensaje' => $msg]);
        } catch (\Throwable $e) {
            error_log('[drive] procesar: ' . $e->getMessage());
            return $this->resultado($id, 'error', ['mensaje' => 'No se pudo cargar (error del servidor): se vuelve a intentar con la siguiente copia.']);
        }
    }
    private function resultado(int $id, string $res, array $resumen): array {
        $this->pdo->prepare("UPDATE personal_drive SET resultado = ?, resumen = ? WHERE id = ?")
                  ->execute([$res, json_encode($resumen, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), $id]);
        return ['resultado' => $res, 'mensaje' => (string)($resumen['mensaje'] ?? '')];
    }
    /** «2 cambios de nombre, 1 ID raro» para el mensaje. */
    private static function motivosCortos(array $ret): string {
        $n = [];
        foreach ($ret as $r) { $t = (string)($r['tipo'] ?? 'otro'); $n[$t] = ($n[$t] ?? 0) + 1; }
        $nom = ['nombre' => ['cambio de nombre', 'cambios de nombre'], 'id' => ['ID que no parece de credencial', 'IDs que no parecen de credencial'],
                'codigo' => ['cambio de ID', 'cambios de ID'], 'parecido' => ['nombre parecido a alguien de la base', 'nombres parecidos a alguien de la base'],
                'mismo' => ['nombre repetido con otro puesto', 'nombres repetidos con otro puesto'],
                'otra' => ['ID que ya es de otra persona', 'IDs que ya son de otra persona'],
                'cambio_id' => ['persona que ya trae su carnet (tenía un ID del sistema)', 'personas que ya traen su carnet (tenían un ID del sistema)'],
                'exenta' => ['cambio de empresa hacia o desde AVBA', 'cambios de empresa hacia o desde AVBA'], 'otro' => ['otro', 'otros']];
        $t = [];
        foreach ($n as $k => $c) $t[] = $c . ' ' . ($nom[$k] ?? $nom['otro'])[$c === 1 ? 0 : 1];
        return implode(', ', $t);
    }

    /** Borra los archivos de más de DIAS_COPIAS días (el renglón queda, sin archivo) y el historial de más de 120 días. */
    private function limpiar(): void {
        try {
            $antes = date('Y-m-d H:i:s', ControlAccesos::ahora() - self::DIAS_COPIAS * 86400);
            $st = $this->pdo->prepare("SELECT id, archivo FROM personal_drive WHERE recibido < ? AND archivo <> ''");
            $st->execute([$antes]);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                $ruta = self::carpeta() . basename((string)$f['archivo']);
                if (is_file($ruta)) @unlink($ruta);
                $this->pdo->prepare("UPDATE personal_drive SET archivo = '' WHERE id = ?")->execute([(int)$f['id']]);
            }
            $this->pdo->prepare("DELETE FROM personal_drive WHERE recibido < ?")->execute([date('Y-m-d H:i:s', ControlAccesos::ahora() - 120 * 86400)]);
        } catch (\Throwable $e) { error_log('[drive] limpiar: ' . $e->getMessage()); }
    }

    /** La copia guardada: ['id', 'ruta', 'archivo', 'nombre', 'recibido'] o null si ya no está. */
    public static function copia(PDO $pdo, int $id): ?array {
        if ($id <= 0) return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT id, archivo, nombre, recibido FROM personal_drive WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f || (string)$f['archivo'] === '') return null;
        $ruta = self::carpeta() . basename((string)$f['archivo']);
        return is_file($ruta) ? ['id' => (int)$f['id'], 'ruta' => $ruta, 'archivo' => (string)$f['archivo'], 'nombre' => (string)$f['nombre'], 'recibido' => (string)$f['recibido']] : null;
    }

    /** ¿Es la copia más nueva? Sólo ésa se puede cargar a mano: una anterior regresaría la base a como estaba. */
    public static function esLaUltima(PDO $pdo, int $id): bool {
        self::asegurar($pdo);
        return $id > 0 && (int)$pdo->query("SELECT MAX(id) FROM personal_drive")->fetchColumn() === $id;
    }

    /** Alguien revisó y cargó a mano una copia («Revisar y cargar»): queda cargada, con quién. */
    public static function marcarCargada(PDO $pdo, int $id, array $usr, string $mensaje): void {
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT resumen FROM personal_drive WHERE id = ?");
            $st->execute([$id]);
            $res = json_decode((string)($st->fetchColumn() ?: '{}'), true) ?: [];
            $res['mensaje_mano'] = mb_substr($mensaje, 0, 500);
            $pdo->prepare("UPDATE personal_drive SET resultado = 'cargada', cargada = ?, cargada_por = ?, resumen = ? WHERE id = ?")
                ->execute([date('Y-m-d H:i:s', ControlAccesos::ahora()), mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150),
                           json_encode($res, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), $id]);
        } catch (\Throwable $e) { error_log('[drive] marcar cargada: ' . $e->getMessage()); }
    }

    /* ── Personal y permisos: estado, clave y pausa ─────────────────────── */

    /** El estado para la pantalla (ADMIN y PLANTA): si está activa, la última revisión del script y las copias recientes. */
    public function estado(array $usr): array {
        if (!Personal::puedeAdministrar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración y el administrador de la planta.'];
        $revisado = $this->ajuste('drive_revisado');
        $filas = $this->pdo->query("SELECT id, recibido, archivo, nombre, modificado, bytes, resultado, resumen, cargada, cargada_por FROM personal_drive ORDER BY id DESC LIMIT 30")->fetchAll(PDO::FETCH_ASSOC);
        // Lo que quedó por revisar sólo de la más nueva (es la única que se puede cargar a mano)
        $copias = array_map(function ($f, $i) {
            $r = json_decode((string)($f['resumen'] ?? ''), true) ?: [];
            if ($i > 0) $r['retenidos'] = $r['ids_asignados'] = [];
            return ['id' => (int)$f['id'], 'recibido' => (string)$f['recibido'], 'nombre' => (string)$f['nombre'], 'modificado' => (string)$f['modificado'],
                    'bytes' => (int)$f['bytes'], 'resultado' => (string)$f['resultado'], 'mensaje' => (string)($r['mensaje'] ?? ''),
                    'mensaje_mano' => (string)($r['mensaje_mano'] ?? ''), 'cargada' => (string)($f['cargada'] ?? ''), 'cargada_por' => (string)$f['cargada_por'],
                    'retenidos' => $r['retenidos'] ?? [], 'total_retenidos' => (int)($r['total_retenidos'] ?? 0), 'ids_asignados' => $r['ids_asignados'] ?? [],
                    'hay_archivo' => (string)$f['archivo'] !== '', 'por_empresa' => !empty($r['por_empresa']), 'avisos' => $i === 0 ? ($r['avisos'] ?? []) : []];
        }, $filas, array_keys($filas));
        $horas = $revisado !== '' ? (ControlAccesos::ahora() - strtotime($revisado)) / 3600 : null;
        return ['status' => 'success', 'activa' => $this->ajuste('drive_clave') !== '', 'pausa' => $this->ajuste('drive_pausa') === '1',
                'clave_fecha' => $this->ajuste('drive_clave_fecha'), 'enlace' => $this->ajuste('drive_enlace'),
                'revisado' => $revisado, 'modificado' => $this->ajuste('drive_modificado'), 'nombre' => $this->ajuste('drive_nombre'),
                'sin_noticias' => $horas !== null && $horas >= self::HORAS_SIN_NOTICIAS, 'ahora' => self::ahoraTexto(),
                'por_empresa' => BaseEmpresas::disponible(), 'copias' => $copias, 'dias_copias' => self::DIAS_COPIAS, 'puede_configurar' => ($usr['rol'] ?? '') === 'ADMIN'];
    }

    /**
     * Una clave nueva (sólo Administración AVBA): la anterior deja de servir. Se guarda sólo su huella; la clave se ve una
     * sola vez, ya puesta en el script que se pega en Google. `enlace`: el del archivo en Drive (opcional, para el script).
     */
    public function nuevaClave(array $p, array $usr): array {
        if (($usr['rol'] ?? '') !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA activa la copia automática.'];
        $clave = 'avba-' . bin2hex(random_bytes(24));
        $this->poner('drive_clave', hash('sha256', $clave));
        $this->poner('drive_clave_fecha', self::ahoraTexto());
        $this->poner('drive_pausa', '0');
        $enlace = trim((string)($p['enlace'] ?? ''));
        if ($enlace !== '' && preg_match('#^[\w\-.:/?=&%\#]{10,240}$#', $enlace)) $this->poner('drive_enlace', $enlace);
        return ['status' => 'success', 'clave' => $clave, 'planta' => Planta::nombre(), 'enlace' => $this->ajuste('drive_enlace'),
                'message' => 'Clave nueva lista. Copia el script a Google ahora: la clave sólo se ve esta vez.'];
    }

    /** Pausar o reanudar (sólo Administración AVBA): en pausa, lo que manda el script no se carga. */
    public function pausa(array $p, array $usr): array {
        if (($usr['rol'] ?? '') !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA.'];
        $en = !empty($p['pausa']) && $p['pausa'] !== '0' && $p['pausa'] !== 'false';
        $this->poner('drive_pausa', $en ? '1' : '0');
        return ['status' => 'success', 'pausa' => $en, 'message' => $en ? 'Copia automática en pausa: lo que mande Drive no se carga.' : 'Copia automática reanudada.'];
    }

    private static function fecha(string $t): string { return $t !== '' ? substr($t, 8, 2) . '/' . substr($t, 5, 2) . ' a las ' . substr($t, 11, 5) : ''; }
}
