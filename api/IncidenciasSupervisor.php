<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — INCIDENCIAS DEL SUPERVISOR (sólo en la planta con supervisores: CDU; cuidado 24 de CLAUDE.md)

   Pedido del usuario: «desde la aplicación de los supervisores, el link que se habilita, ellos puedan levantar incidencias,
   escanear el QR de una persona y que haya opciones predeterminadas, mal uso de PP o alguna incidencia general como un trabajo
   mal ejecutado, sin el equipo adecuado… o en su defecto también poner un cuadro de texto… inclusive tomar una fotografía de la
   incidencia si así lo desea el supervisor, pero prefiero que primero sea la lista y la fotografía sea opcional».

   · Van en la MISMA tabla que las de la caseta (accesos_incidencias), con origen «supervisor», lugar «SUPERVISIÓN» y su tipo con
     «S_» delante (S_EPP, S_TRABAJO…). Así salen en todo lo que ya enseña las incidencias de una persona: la caseta la avisa en
     amarillo al leer su credencial (CDU), «Buscar persona», la lista del turno y la franja de Administración, el tablero con su
     Excel y su PDF. Las cuentas de la caseta no pueden mandar estos tipos (registrarIncidencia sólo acepta los suyos).
   · Las opciones son la regla supervisor.incidencias de api/accesos-tarjeta.json (clave, texto, ayuda, icono; cada planta la puede
     cambiar en tarjeta.supervisor): se agregan o se quitan sin tocar el código. Una que se quite deja de ofrecerse; lo que ya se
     levantó con ella sale como «Reporte del supervisor». Con OTRO el comentario es obligatorio.
   · La FOTO es opcional y, a diferencia de la de las credenciales (cuidado 7: ésas nunca salen del teléfono), SÍ se guarda en el
     servidor (uploads/accesos/incidencias/AAAA/MM/): es la evidencia de lo que vio el supervisor. La ven Administración, el
     administrador de la planta y la caseta (descargar.php?tipo=incidencia_foto); no cuenta ni se borra con las «fotos de
     credenciales de antes» (ControlAccesos::fotosEnServidor).
   · Quién la levantó: con el enlace (sin cuenta) el nombre que escribió el supervisor (su teléfono lo recuerda), con su cuenta el de
     la cuenta. Quien la levantó la puede quitar en sus primeras 18 h (lo anotado por error; con el enlace, el teléfono que la
     levantó: sabe su identificador); Administración AVBA, siempre (INCIDENCIA_ELIMINAR, como cualquier incidencia).
   · Sólo el código de PRUEBA del supervisor (regla qr.prueba) no se guarda: la pantalla lo simula.
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Planta.php';
require_once __DIR__ . '/Personal.php';
require_once __DIR__ . '/EnlaceSupervisor.php';

final class IncidenciasSupervisor {
    public const PREFIJO = 'S_';
    public const ORIGEN = 'supervisor';
    public const LUGAR = 'SUPERVISIÓN';
    /** El nombre de una que ya no está en la regla (se quitó la opción) */
    public const SIN_TIPO = 'Reporte del supervisor';
    /** Las de siempre, por si la regla falta o viene mal escrita (las mismas de api/accesos-tarjeta.json) */
    private const POR_OMISION = [
        ['clave' => 'EPP', 'texto' => 'Mal uso del EPP', 'ayuda' => 'Casco, lentes, guantes, arnés… mal puestos o sin usar', 'icono' => '🦺'],
        ['clave' => 'TRABAJO', 'texto' => 'Trabajo mal ejecutado', 'ayuda' => '', 'icono' => '🛠️'],
        ['clave' => 'EQUIPO', 'texto' => 'Sin el equipo adecuado', 'ayuda' => 'La herramienta o el equipo que pide el trabajo', 'icono' => '🧰'],
        ['clave' => 'INSEGURO', 'texto' => 'Acto inseguro', 'ayuda' => 'Se pone en riesgo o pone en riesgo a otros', 'icono' => '⚠️'],
        ['clave' => 'PERMISO', 'texto' => 'Sin permiso de trabajo', 'ayuda' => '', 'icono' => '📋'],
        ['clave' => 'SENAL', 'texto' => 'No respeta señalamientos o barricadas', 'ayuda' => '', 'icono' => '🚧'],
        ['clave' => 'OTRO', 'texto' => 'Otra incidencia', 'ayuda' => 'Escribe qué pasó', 'icono' => '✏️'],
    ];

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    /** ¿Esta planta tiene supervisores? (CDU; en ATC el perfil no existe) */
    public static function disponible(): bool { return EnlaceSupervisor::disponible(); }

    /** ¿Es una incidencia del supervisor? (por su tipo) */
    public static function esSuya(string $tipo): bool { return strncmp($tipo, self::PREFIJO, strlen(self::PREFIJO)) === 0; }

    /** Las opciones de la regla supervisor.incidencias, en orden: [clave => {clave, texto, ayuda, icono}] */
    public static function tipos(): array {
        static $cache = null;
        if ($cache !== null) return $cache;
        $l = ControlAccesos::reglasTarjeta()['reglas']['supervisor']['incidencias'] ?? null;
        $out = [];
        if (is_array($l)) {
            foreach ($l as $x) {
                if (!is_array($x)) continue;
                $c = strtoupper(trim((string)($x['clave'] ?? '')));
                $t = trim((string)($x['texto'] ?? ''));
                if (!preg_match('/^[A-Z0-9_]{1,18}$/', $c) || $t === '' || isset($out[$c])) continue;
                $out[$c] = ['clave' => $c, 'texto' => mb_substr($t, 0, 60), 'ayuda' => mb_substr(trim((string)($x['ayuda'] ?? '')), 0, 90),
                            'icono' => mb_substr(trim((string)($x['icono'] ?? '')), 0, 8)];
            }
        }
        if (!$out) foreach (self::POR_OMISION as $x) $out[$x['clave']] = $x;
        return $cache = $out;
    }

    /** El nombre de un tipo «S_…» como se lee en las pantallas y los reportes ('' si no es del supervisor) */
    public static function nombre(string $tipo): string {
        if (!self::esSuya($tipo)) return '';
        $t = self::tipos()[substr($tipo, strlen(self::PREFIJO))] ?? null;
        return $t ? $t['texto'] : self::SIN_TIPO;
    }

    /**
     * SUP_INCIDENCIA: levantar una incidencia (con el enlace o con la cuenta del supervisor o de Administración). Datos: uid, codigo
     * (el ID de la persona: el QR de su carnet o el número escrito), tipo (la clave de la opción), detalle (opcional; obligatorio con
     * OTRO), quien (con el enlace: el nombre del supervisor), capturado (la hora del teléfono) y, opcional, la foto (archivo «foto»).
     * $quien: ['usuario' => la cuenta ('' con el enlace), 'nombre' => su nombre, 'enlace' => true|false].
     */
    public function registrar(array $p, array $archivo, array $quien): array {
        if (!self::disponible()) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no hay supervisores.'];
        ControlAccesos::asegurarIncidencias($this->pdo);
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Incidencia sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM accesos_incidencias WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true, 'message' => 'Esa incidencia ya estaba guardada.'];

        // La persona: el ID del carnet (su QR trae «AVBA-0001» o el número; escrito, con o sin ceros)
        $codigo = Personal::limpiarId($p['codigo'] ?? '');
        if (!preg_match('/^[0-9]{1,9}$/', $codigo) || ControlAccesos::claveId($codigo) === '0') {
            return ['status' => 'error', 'message' => 'Falta el ID de la persona: escanea el QR de su carnet o escribe su número.'];
        }
        $prueba = EnlaceSupervisor::codigoPrueba();
        if ($prueba !== '' && ControlAccesos::claveId($codigo) === ControlAccesos::claveId($prueba)) {
            return ['status' => 'error', 'codigo' => 'PRUEBA', 'message' => 'Es el código de PRUEBA: la incidencia no se guarda.'];
        }
        // Qué pasó: una opción de la regla (llega con o sin «S_»)
        $clave = strtoupper(trim((string)($p['tipo'] ?? '')));
        if (self::esSuya($clave)) $clave = substr($clave, strlen(self::PREFIJO));
        $tipos = self::tipos();
        if (!isset($tipos[$clave])) return ['status' => 'error', 'message' => 'Elige qué pasó.'];
        $detalle = mb_substr(trim((string)preg_replace('/\s+/u', ' ', (string)preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)($p['detalle'] ?? '')))), 0, 500);
        if ($clave === 'OTRO' && $detalle === '') return ['status' => 'error', 'message' => 'Escribe qué pasó.'];
        // Quién la levanta: con el enlace no hay cuenta, el supervisor escribe su nombre (su teléfono lo recuerda)
        $por = !empty($quien['enlace']) ? self::nombreLimpio($p['quien'] ?? '') : self::nombreLimpio($quien['nombre'] ?? '');
        if ($por === '') {
            if (!empty($quien['enlace'])) return ['status' => 'error', 'message' => 'Escribe tu nombre: quién levanta la incidencia.'];
            $por = self::nombreLimpio($quien['usuario'] ?? '');
        }
        // Cuándo: la hora del teléfono (también lo que se guardó sin señal); una hora imposible se cambia por la de llegada
        $ahora = ControlAccesos::ahora();
        $cap = (string)($p['capturado'] ?? '');
        $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $cap) ? strtotime($cap) : false;
        if ($t === false || $t > $ahora + 900 || $t < $ahora - 30 * 86400) $t = $ahora;
        $cap = date('Y-m-d H:i:s', $t);
        // El nombre es el de la base (si no está, se guarda sólo el ID: la pantalla dice «no está en la base»)
        $nombre = Personal::nombreDe($this->pdo, $codigo);
        if ($nombre !== '') $codigo = $this->codigoDeBase($codigo);
        else $codigo = Personal::idMostrado($codigo);
        // La foto (opcional): la evidencia; ésta sí se guarda en el servidor
        $foto = ''; $mini = '';
        $err = (int)($archivo['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err !== UPLOAD_ERR_NO_FILE) {
            if ($err !== UPLOAD_ERR_OK || empty($archivo['tmp_name'])) return ['status' => 'error', 'message' => 'No llegó la foto completa: vuelve a intentarlo.'];
            if ($mal = ControlAccesos::fotoInvalida($archivo)) return ['status' => 'error', 'message' => $mal];
            $g = ControlAccesos::guardarFoto($archivo, $uid, substr($cap, 0, 10), 'incidencias');
            if (!$g) return ['status' => 'error', 'message' => 'No se pudo guardar la foto en el servidor.'];
            [$foto, $mini] = $g;
        }
        [$tf, $tt] = ControlAccesos::turnoReloj($cap);                     // el turno del reloj, como las de la caseta
        try {
            $this->pdo->prepare(
                "INSERT INTO accesos_incidencias (uid, tipo, detalle, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, nombre, origen, foto, foto_mini, usuario, usuario_nombre)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, self::PREFIJO . $clave, $detalle, substr($cap, 0, 10), $cap, date('Y-m-d H:i:s'), $tf, $tt, self::LUGAR,
                        $codigo, mb_substr($nombre, 0, 150), self::ORIGEN, $foto, $mini,
                        !empty($quien['enlace']) ? '' : mb_substr((string)($quien['usuario'] ?? ''), 0, 50), mb_substr($por, 0, 150)]);
        } catch (\PDOException $e) {
            $this->borrarArchivos([$foto, $mini]);
            $ya->execute([$uid]);
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true, 'message' => 'Esa incidencia ya estaba guardada.'];
            throw $e;
        }
        return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'codigo' => $codigo, 'persona' => $nombre, 'con_foto' => $foto !== '',
                'message' => 'Incidencia guardada: ' . $tipos[$clave]['texto'] . ' · ' . ($nombre !== '' ? $nombre : 'ID ' . $codigo) . '.'];
    }

    /**
     * SUP_INCIDENCIA_QUITAR (uid): lo que se levantó por error. Quien la levantó, en sus primeras 18 horas (con el enlace: una que
     * se levantó con el enlace; el teléfono que la levantó sabe su identificador); Administración AVBA, siempre.
     */
    public function quitar(array $p, array $quien, bool $esAdmin): array {
        ControlAccesos::asegurarIncidencias($this->pdo);
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Falta cuál incidencia.'];
        $st = $this->pdo->prepare("SELECT * FROM accesos_incidencias WHERE uid = ?");
        $st->execute([$uid]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'ya_no_estaba' => true, 'message' => 'La incidencia ya no estaba.'];
        if ((string)$f['origen'] !== self::ORIGEN) return ['status' => 'error', 'message' => 'Esa incidencia no la levantó un supervisor.'];
        $suya = !empty($quien['enlace']) ? (string)$f['usuario'] === '' : (string)$f['usuario'] === (string)($quien['usuario'] ?? "\0");
        if (!$esAdmin && (!$suya || !ControlAccesos::reciente((string)$f['recibido']))) {
            return ['status' => 'error', 'message' => 'Sólo se puede quitar en sus primeras ' . ControlAccesos::HORAS_PARA_BORRAR . ' horas (lo anotado por error); después, pídeselo a Administración AVBA.'];
        }
        $this->borrarArchivos([(string)$f['foto'], (string)$f['foto_mini']]);
        $this->pdo->prepare("DELETE FROM accesos_incidencias WHERE id = ?")->execute([(int)$f['id']]);
        return ['status' => 'success', 'message' => 'Incidencia quitada.'];
    }

    /** Un nombre de persona: mayúsculas, un espacio entre palabras, sin caracteres de control */
    private static function nombreLimpio($v): string {
        $s = trim((string)preg_replace('/\s+/u', ' ', (string)preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)$v)));
        return mb_substr(mb_strtoupper($s, 'UTF-8'), 0, 60);
    }

    /** El ID como viene en la base («00001»), para que se vea igual que en lo demás */
    private function codigoDeBase(string $codigo): string {
        $st = $this->pdo->prepare("SELECT codigo FROM personal WHERE clave = ? LIMIT 1");
        $st->execute([ControlAccesos::claveId($codigo)]);
        $c = $st->fetchColumn();
        return $c !== false && $c !== '' ? (string)$c : Personal::idMostrado($codigo);
    }

    private function borrarArchivos(array $rutas): void {
        foreach ($rutas as $rel) {
            if (is_string($rel) && $rel !== '' && strpos($rel, '..') === false && strncmp($rel, 'incidencias/', 12) === 0) @unlink(ControlAccesos::carpeta() . $rel);
        }
    }
}
