<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — el REGISTRO del personal de AVBA por enlace (sólo la planta con el QR propio: CDU; cuidado 32)

   Pedido del usuario: «un apartado donde yo le pueda compartir este link al personal de AVBA y ellos llenen sus datos. Y ahí
   mismo al guardar, el sistema los asocie con un QR… nombre completo, tipo sanguíneo, altura, peso, alguna identificación
   oficial y el medio de pago, que pongan su clave interbancaria y a nombre de quién está la cuenta». Respuestas del usuario:
   el QR funciona en la caseta «hasta que Nómina apruebe» y sólo en CDU.

   · El enlace (registro.html#k=<clave>): lo crea Nómina o Administración AVBA en Control de asistencia → Registros. La clave
     va en el FRAGMENTO de la dirección (el navegador no la manda al servidor al abrir la página) y la página la manda en el
     encabezado X-Registro. Con ella sólo REG_FORM (saber que el enlace sirve) y REG_ENVIAR (mandar un registro). «Cambiar el
     enlace» pone uno nuevo y el anterior deja de servir; «Desactivar» lo quita.
   · Cada registro es una SOLICITUD (tabla asis_registros) por revisar: nada entra solo a la base del personal ni a los
     colaboradores. Quien no tiene QR de AVBA recibe al guardar su NÚMERO (reservado: ca_ajustes.ids_propios_ultimo, como los
     demás; nunca se le da a nadie más), pero en la caseta no sirve hasta que Nómina o Administración aprueban: así quien
     tenga el enlace no entra a la planta (el personal de AVBA entra en verde aunque le falte el IMSS o el SUA: cuidado 28) ni
     le cambia la cuenta bancaria a un compañero escribiendo su nombre.
   · Aprobar (REG_APROBAR): un colaborador NUEVO (planta y puesto los pone Nómina; su QR es el reservado) o uno que YA EXISTE
     (conserva su QR; si no tenía, recibe el reservado). Rechazar (REG_RECHAZAR, con su motivo) borra las fotos de la
     identificación y los datos de salud y de la cuenta: sólo se queda el nombre, el motivo y quién.
   · Estado (REG_ESTADO): el teléfono que mandó el registro guarda una clave suya (token, sólo su huella en la base) y con ella
     pregunta cómo va, aunque el enlace ya haya cambiado.
   · Las fotos de la identificación se guardan en uploads/accesos/registro/AAAA/MM/ (cerrada al acceso directo) y sólo las baja
     Nómina o Administración (descargar.php?tipo=registro_id&id=N&lado=f|r). La CLABE completa sólo en el detalle (REG_VER).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Planta.php';
require_once __DIR__ . '/Personal.php';
require_once __DIR__ . '/Asistencia.php';

final class RegistroAvba {
    /** Con el enlace (sin sesión) sólo se puede esto */
    public const ACCIONES_ENLACE = ['REG_FORM', 'REG_ENVIAR'];
    /** Lo de Nómina y Administración AVBA */
    public const ACCIONES = ['REG_ENLACE', 'REG_ENLACE_NUEVO', 'REG_ENLACE_QUITAR', 'REG_LISTAR', 'REG_VER', 'REG_APROBAR', 'REG_RECHAZAR'];
    /** Los tipos de sangre (NS: no lo sabe) */
    public const SANGRE = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'NS'];
    /** Las identificaciones oficiales (con reverso obligatorio: INE y licencia) */
    public const IDENT = ['INE' => 'INE (credencial para votar)', 'PASAPORTE' => 'Pasaporte', 'LICENCIA' => 'Licencia de conducir', 'OTRA' => 'Otra identificación oficial'];
    private const CON_REVERSO = ['INE', 'LICENCIA'];
    /** Los bancos más comunes por los 3 primeros números de la CLABE (sólo para enseñarlo: la CLABE se revisa con su dígito) */
    public const BANCOS = ['002' => 'BANAMEX', '012' => 'BBVA MÉXICO', '014' => 'SANTANDER', '021' => 'HSBC', '030' => 'BANBAJÍO', '036' => 'INBURSA',
                           '042' => 'MIFEL', '044' => 'SCOTIABANK', '058' => 'BANREGIO', '059' => 'INVEX', '062' => 'AFIRME', '072' => 'BANORTE',
                           '127' => 'BANCO AZTECA', '130' => 'COMPARTAMOS', '137' => 'BANCOPPEL', '156' => 'SABADELL', '166' => 'BANCO DEL BIENESTAR',
                           '638' => 'NU MÉXICO', '646' => 'STP', '722' => 'MERCADO PAGO', '728' => 'SPIN BY OXXO'];
    /** Tope de registros que llegan por hora (todos los teléfonos) y de pendientes: alguien con el enlace no llena la lista */
    public const POR_HORA = 40;
    public const MAX_PENDIENTES = 300;
    private const CARPETA = 'registro';

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    /** ¿Esta planta tiene el registro? (la del QR propio del personal de AVBA: CDU) */
    public static function disponible(): bool { return Asistencia::conPropios() || Planta::avbaDeLaBase(); }
    public static function noDisponible(): array {
        return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no está el registro del personal de AVBA.'];
    }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        Personal::asegurarTablas($pdo);                       // ca_ajustes
        // Nace completa (el hosting no deja ALTER). 'token': la huella (sha256) de la clave del teléfono que lo mandó. 'qr': el
        // número reservado al guardar (sin QR de AVBA); 'qr_pedido': el que dijo tener; 'qr_final': el que quedó al aprobarlo.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_registros (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               token          CHAR(64)     NOT NULL,
               recibido       DATETIME     NOT NULL,
               nombre         VARCHAR(150) NOT NULL,
               sangre         VARCHAR(4)   NOT NULL DEFAULT '',
               altura         SMALLINT     NOT NULL DEFAULT 0,
               peso           DECIMAL(5,1) NOT NULL DEFAULT 0,
               ident_tipo     VARCHAR(12)  NOT NULL DEFAULT '',
               ident_otra     VARCHAR(60)  NOT NULL DEFAULT '',
               ident_frente   VARCHAR(160) NOT NULL DEFAULT '',
               ident_reverso  VARCHAR(160) NOT NULL DEFAULT '',
               clabe          VARCHAR(18)  NOT NULL DEFAULT '',
               titular        VARCHAR(150) NOT NULL DEFAULT '',
               qr             VARCHAR(8)   NOT NULL DEFAULT '',
               qr_pedido      VARCHAR(8)   NOT NULL DEFAULT '',
               estado         CHAR(1)      NOT NULL DEFAULT 'P',
               colaborador_id INT          NULL,
               qr_final       VARCHAR(8)   NOT NULL DEFAULT '',
               revisado       DATETIME     NULL,
               revisado_por   VARCHAR(150) NOT NULL DEFAULT '',
               motivo         VARCHAR(255) NOT NULL DEFAULT '',
               consentimiento DATETIME     NOT NULL,
               UNIQUE KEY uk_uid (uid),
               KEY idx_estado (estado, recibido),
               KEY idx_colaborador (colaborador_id, estado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $hecho[$k] = true;
    }

    /* ── El enlace ─────────────────────────────────────────────────────────────── */

    /** La clave que trae la petición (encabezado X-Registro) */
    public static function dePeticion(): string { return mb_substr(trim((string)($_SERVER['HTTP_X_REGISTRO'] ?? '')), 0, 100); }

    public static function valida(PDO $pdo, string $k): bool {
        if (!self::disponible() || !preg_match('/^[A-Za-z0-9_-]{20,64}$/', $k)) return false;
        $g = self::ajuste($pdo, 'reg_enlace');
        return $g !== '' && hash_equals($g, $k);
    }

    /** REG_ENLACE: el estado (la dirección completa con su QR, cuándo y quién lo creó) */
    public function enlace(array $p): array {
        Personal::asegurarTablas($this->pdo);
        $k = self::ajuste($this->pdo, 'reg_enlace');
        $r = ['status' => 'success', 'activo' => $k !== '', 'planta' => Planta::nombre()];
        if ($k !== '') {
            $url = self::base((string)($p['base'] ?? '')) . 'registro.html#k=' . $k;
            $r += ['url' => $url, 'qr' => Personal::caminoQr($url, 'M'), 'fecha' => self::ajuste($this->pdo, 'reg_enlace_fecha'), 'por' => self::ajuste($this->pdo, 'reg_enlace_por')];
        }
        return $r;
    }
    /** REG_ENLACE_NUEVO: uno nuevo (o el primero); el anterior deja de servir */
    public function enlaceNuevo(array $usr, array $p): array {
        Personal::asegurarTablas($this->pdo);
        $k = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');          // 32 caracteres al azar
        $habia = self::ajuste($this->pdo, 'reg_enlace') !== '';
        self::poner($this->pdo, 'reg_enlace', $k);
        self::poner($this->pdo, 'reg_enlace_fecha', date('Y-m-d H:i:s', ControlAccesos::ahora()));
        self::poner($this->pdo, 'reg_enlace_por', (string)($usr['nombre'] ?? $usr['usuario'] ?? ''));
        return ['message' => $habia ? 'Enlace nuevo listo: el anterior ya no sirve. Manda éste al personal de AVBA.' : 'Enlace listo: cópialo y mándalo al personal de AVBA.']
               + $this->enlace($p);
    }
    /** REG_ENLACE_QUITAR: nadie se registra con el enlace hasta que se cree otro (lo ya recibido se queda) */
    public function enlaceQuitar(array $p): array {
        Personal::asegurarTablas($this->pdo);
        $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave IN ('reg_enlace', 'reg_enlace_fecha', 'reg_enlace_por')");
        return ['message' => 'Enlace desactivado: ya nadie puede registrarse con él. Los registros que llegaron se quedan.'] + $this->enlace($p);
    }

    /** REG_FORM (con el enlace): que sirve y lo que la página enseña */
    public function form(): array {
        return ['status' => 'success', 'planta' => Planta::nombre(), 'sangre' => self::SANGRE, 'identificaciones' => self::IDENT, 'bancos' => self::BANCOS,
                'qr_desde' => Planta::ids()['propios']['desde'] ?? 0] + (Planta::avbaDeLaBase() ? ['un_solo_qr' => true] : []);      // (TMZ, cuidado 60) no se pregunta por su QR: es el que ya tiene
    }

    /* ── Mandar un registro (con el enlace) ────────────────────────────────────── */

    /**
     * REG_ENVIAR (multipart): uid, token (la clave del teléfono, para preguntar después cómo va), nombre, qr_pedido (opcional: el
     * número de su QR de AVBA si ya tiene), sangre, altura (en metros o centímetros), peso (kg), ident_tipo, ident_otra (con OTRA),
     * consentimiento (1), clabe, titular; archivos «frente» y, con INE o licencia, «reverso».
     */
    public function enviar(array $p, array $frente, array $reverso): array {
        if (!self::disponible()) return self::noDisponible();
        self::asegurar($this->pdo);
        $uid = (string)($p['uid'] ?? '');
        $token = (string)($p['token'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid) || !preg_match('/^[A-Za-z0-9_-]{24,64}$/', $token)) return self::error('Vuelve a abrir el enlace e inténtalo otra vez.');
        $huella = hash('sha256', $token);
        // El mismo registro otra vez (la señal se cortó y el teléfono lo vuelve a mandar): la misma respuesta
        $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE uid = ?");
        $st->execute([$uid]);
        if ($ya = $st->fetch(PDO::FETCH_ASSOC)) {
            if (!hash_equals((string)$ya['token'], $huella)) return self::error('Vuelve a abrir el enlace e inténtalo otra vez.');
            return $this->recibido($ya, true);
        }

        $nombre = self::nombre($p['nombre'] ?? '');
        if ($nombre === '') return self::error('Escribe tu nombre completo, como viene en tu identificación (nombre y apellidos).');
        $qrPedido = '';
        $pedido = Planta::avbaDeLaBase() ? '' : preg_replace('/\s+/', '', (string)($p['qr_pedido'] ?? ''));
        if ($pedido !== '') {
            $pedido = ltrim(preg_replace('/^AVBA-?/i', '', $pedido), '0');
            if (!ctype_digit($pedido) || !Planta::idPropio($pedido)) return self::error('Ese no es un número de QR de AVBA (empieza con ' . substr((string)(Planta::ids()['propios']['desde'] ?? 9), 0, 1) . ' y tiene 5 números). Si no lo sabes, elige «No tengo».');
            $qrPedido = $pedido;
        }
        $sangre = strtoupper(str_replace([' ', '−', '–'], ['', '-', '-'], (string)($p['sangre'] ?? '')));
        if (!in_array($sangre, self::SANGRE, true)) return self::error('Elige tu tipo de sangre (o «No lo sé»).');
        $altura = self::altura($p['altura'] ?? '');
        if (!$altura) return self::error('Escribe tu altura en metros, por ejemplo 1.72.');
        $peso = self::peso($p['peso'] ?? '');
        if (!$peso) return self::error('Escribe tu peso en kilos, por ejemplo 78.');
        $tipo = strtoupper(trim((string)($p['ident_tipo'] ?? '')));
        if (!isset(self::IDENT[$tipo])) return self::error('Elige qué identificación oficial vas a fotografiar.');
        $otra = $tipo === 'OTRA' ? mb_substr(textoEstandar($p['ident_otra'] ?? ''), 0, 60) : '';
        if ($tipo === 'OTRA' && mb_strlen($otra) < 3) return self::error('Escribe qué identificación es (por ejemplo, cartilla militar).');
        $clabe = preg_replace('/\D+/', '', (string)($p['clabe'] ?? ''));
        if (strlen($clabe) !== 18) return self::error('La CLABE interbancaria tiene 18 números: revísala en tu app del banco o en tu estado de cuenta.');
        if (!self::clabeValida($clabe)) return self::error('Esa CLABE no es correcta (su último número no cuadra): revísala número por número.');
        $titular = self::nombre($p['titular'] ?? '');
        if ($titular === '') return self::error('Escribe a nombre de quién está la cuenta (nombre y apellidos).');
        if ((string)($p['consentimiento'] ?? '') !== '1') return self::error('Para enviar tus datos tienes que aceptar el aviso de privacidad.');
        // Las fotos de la identificación
        $hayRev = (int)($reverso['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;
        if (($m = self::fotoMala($frente, 'del frente')) !== '') return self::error($m);
        if (in_array($tipo, self::CON_REVERSO, true) && !$hayRev) return self::error('Falta la foto de la parte de atrás de tu identificación.');
        if ($hayRev && ($m = self::fotoMala($reverso, 'de la parte de atrás')) !== '') return self::error($m);
        // Que nadie llene la lista con el enlace
        $ahora = ControlAccesos::ahora();
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM asis_registros WHERE recibido >= ?");
        $st->execute([date('Y-m-d H:i:s', $ahora - 3600)]);
        if ((int)$st->fetchColumn() >= self::POR_HORA) return self::error('Llegaron muchos registros en la última hora: inténtalo en un rato.', 429);
        if ((int)$this->pdo->query("SELECT COUNT(*) FROM asis_registros WHERE estado = 'P'")->fetchColumn() >= self::MAX_PENDIENTES)
            return self::error('Hay demasiados registros esperando revisión: avísale a Nómina de AVBA.', 429);

        $fecha = date('Y-m-d', $ahora);
        $f = $this->guardarFoto($frente, $uid . '_f', $fecha);
        if ($f === '') return self::error('No se pudo guardar la foto de tu identificación: inténtalo otra vez.', 500);
        $r = '';
        if ($hayRev) {
            $r = $this->guardarFoto($reverso, $uid . '_r', $fecha);
            if ($r === '') { $this->borrarArchivos([$f]); return self::error('No se pudo guardar la foto de tu identificación: inténtalo otra vez.', 500); }
        }
        // Quien no tiene QR de AVBA: su número, reservado (no sirve en la caseta hasta que se apruebe)
        $qr = '';
        if ($qrPedido === '' && !Planta::avbaDeLaBase()) {
            $res = (new Personal($this->pdo))->reservarPropio();
            if (empty($res['clave'])) { $this->borrarArchivos([$f, $r]); return self::error($res['error'] ?? 'No se pudo apartar tu QR: inténtalo otra vez.', 500); }
            $qr = (string)$res['clave'];
        }
        $cuando = date('Y-m-d H:i:s', $ahora);
        try {
            $this->pdo->prepare(
                "INSERT INTO asis_registros (uid, token, recibido, nombre, sangre, altura, peso, ident_tipo, ident_otra, ident_frente, ident_reverso, clabe, titular, qr, qr_pedido, estado, consentimiento)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'P', ?)"
            )->execute([$uid, $huella, $cuando, $nombre, $sangre, $altura, $peso, $tipo, $otra, $f, $r, $clabe, $titular, $qr, $qrPedido, $cuando]);
        } catch (\PDOException $e) {
            $this->borrarArchivos([$f, $r]);
            $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE uid = ?");
            $st->execute([$uid]);
            if (($ya = $st->fetch(PDO::FETCH_ASSOC)) && hash_equals((string)$ya['token'], $huella)) return $this->recibido($ya, true);
            throw $e;
        }
        $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE uid = ?");
        $st->execute([$uid]);
        return $this->recibido($st->fetch(PDO::FETCH_ASSOC), false);
    }

    /** La respuesta de un registro recibido */
    private function recibido(array $f, bool $duplicado): array {
        $e = $this->estadoDe($f);
        $msg = Planta::avbaDeLaBase() ? 'Listo, ' . $this->primerNombre((string)$f['nombre']) . ': tus datos se enviaron. Nómina los revisa y con ellos te paga. Si ya tienes tu QR de la caseta, es el mismo. Si eres nuevo, tu QR te aparece aquí, en este mismo enlace, cuando Nómina te apruebe.'
             : ($f['qr'] !== '' ? 'Listo, ' . $this->primerNombre((string)$f['nombre']) . ': tus datos se enviaron. Tu QR de AVBA es el ' . Personal::idMostrado((string)$f['qr']) . '. Funcionará en la caseta cuando Nómina revise tus datos y los apruebe.'
                               : 'Listo, ' . $this->primerNombre((string)$f['nombre']) . ': tus datos se enviaron. Nómina los revisa y los liga a tu QR de AVBA.');
        return ['status' => 'success', 'id' => (int)$f['id'], 'duplicado' => $duplicado, 'message' => $msg] + $e;
    }

    /** REG_ESTADO (sin sesión, con las claves de los teléfonos): cómo va cada uno. tokens: [..] (hasta 20). Responde en el mismo orden. */
    public function estado(array $p): array {
        if (!self::disponible()) return self::noDisponible();
        self::asegurar($this->pdo);
        $tokens = array_slice(array_values(array_filter((array)($p['tokens'] ?? []), 'is_string')), 0, 20);
        $out = [];
        foreach ($tokens as $t) {
            if (!preg_match('/^[A-Za-z0-9_-]{24,64}$/', $t)) { $out[] = null; continue; }
            $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE token = ? ORDER BY id DESC LIMIT 1");
            $st->execute([hash('sha256', $t)]);
            $f = $st->fetch(PDO::FETCH_ASSOC);
            $out[] = $f ? ['nombre' => (string)$f['nombre'], 'recibido' => (string)$f['recibido']] + $this->estadoDe($f) : null;
        }
        return ['status' => 'success', 'registros' => $out];
    }

    /** Lo que se le dice al teléfono: estado P | A | R, su QR (el reservado, el que ya tenía o el que quedó) y su dibujo */
    private function estadoDe(array $f): array {
        $estado = (string)$f['estado'];
        $qr = $estado === 'A' ? (string)$f['qr_final'] : ($estado === 'P' ? (string)$f['qr'] : '');
        $r = ['estado' => $estado, 'qr' => $qr !== '' ? Personal::idMostrado($qr) : '', 'qr_pedido' => $f['qr_pedido'] !== '' ? Personal::idMostrado((string)$f['qr_pedido']) : ''];
        if ($qr !== '') $r['qr_d'] = Personal::caminoQr(Planta::textoCarnet(Personal::idMostrado($qr)));
        if ($estado === 'R') $r['motivo'] = (string)$f['motivo'];
        if ($estado !== 'P') $r['revisado'] = (string)$f['revisado'];
        return $r;
    }

    /* ── Nómina y Administración AVBA: revisar, aprobar y rechazar ──────────────────────────── */

    /** REG_LISTAR {estado: P | A | R (por omisión P)}: los registros (los 200 más recientes) con cuántos hay de cada uno */
    public function listar(array $p): array {
        self::asegurar($this->pdo);
        $estado = (string)($p['estado'] ?? 'P');
        if (!in_array($estado, ['P', 'A', 'R'], true)) $estado = 'P';
        $cuenta = ['P' => 0, 'A' => 0, 'R' => 0];
        foreach ($this->pdo->query("SELECT estado, COUNT(*) n FROM asis_registros GROUP BY estado")->fetchAll(PDO::FETCH_ASSOC) as $x) $cuenta[$x['estado']] = (int)$x['n'];
        $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE estado = ? ORDER BY " . ($estado === 'P' ? 'recibido ASC' : 'revisado DESC') . ", id DESC LIMIT 200");
        $st->execute([$estado]);
        $asis = new Asistencia($this->pdo);
        $filas = array_map(fn($f) => $this->fila($f, $asis, $estado === 'P'), $st->fetchAll(PDO::FETCH_ASSOC));
        return ['status' => 'success', 'estado' => $estado, 'cuenta' => $cuenta, 'registros' => $filas,
                'un_solo_qr' => Planta::avbaDeLaBase(), 'planta_personal' => Asistencia::plantaDelPersonalNombre(), 'enlace' => self::ajuste($this->pdo, 'reg_enlace') !== '',
                'puestos' => Planta::puestosAvba(),      // (CDU) la lista desplegable del puesto al aprobar (regla puestosAvba)
                // (cuidado 37) de esa lista, los que trabajan en turno de día o de noche: al elegirlos se elige también su turno
                'puestos_turno' => array_values(array_filter(Planta::puestosAvba(), fn($x) => Asistencia::tieneTurno($x)))];
    }

    /** REG_VER {id} o {colaborador_id} (su último registro aprobado): todo, con la CLABE completa */
    public function ver(array $p): array {
        self::asegurar($this->pdo);
        $id = (int)($p['id'] ?? 0); $cid = (int)($p['colaborador_id'] ?? 0);
        if ($id) { $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE id = ?"); $st->execute([$id]); }
        elseif ($cid) { $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE colaborador_id = ? AND estado = 'A' ORDER BY revisado DESC, id DESC LIMIT 1"); $st->execute([$cid]); }
        else return self::error('Falta cuál registro.');
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return $cid ? ['status' => 'success', 'registro' => null] : self::error('Ese registro ya no existe.');
        return ['status' => 'success', 'registro' => $this->fila($f, new Asistencia($this->pdo), (string)$f['estado'] === 'P', true)];
    }

    private function fila(array $f, Asistencia $asis, bool $candidatos, bool $completa = false): array {
        $clabe = (string)$f['clabe'];
        $r = ['id' => (int)$f['id'], 'recibido' => (string)$f['recibido'], 'nombre' => (string)$f['nombre'], 'sangre' => (string)$f['sangre'],
              'altura' => (int)$f['altura'], 'peso' => (float)$f['peso'], 'ident_tipo' => (string)$f['ident_tipo'],
              'ident' => $f['ident_tipo'] === 'OTRA' && $f['ident_otra'] !== '' ? (string)$f['ident_otra'] : (self::IDENT[$f['ident_tipo']] ?? (string)$f['ident_tipo']),
              'con_frente' => $f['ident_frente'] !== '', 'con_reverso' => $f['ident_reverso'] !== '',
              'clabe_fin' => $clabe !== '' ? substr($clabe, -4) : '', 'banco' => self::banco($clabe), 'titular' => (string)$f['titular'],
              'titular_distinto' => $f['titular'] !== '' && !Asistencia::mismaPersona((string)$f['titular'], (string)$f['nombre']),
              'qr' => $f['qr'] !== '' ? Personal::idMostrado((string)$f['qr']) : '', 'qr_pedido' => $f['qr_pedido'] !== '' ? Personal::idMostrado((string)$f['qr_pedido']) : '',
              'estado' => (string)$f['estado'], 'revisado' => (string)($f['revisado'] ?? ''), 'revisado_por' => (string)$f['revisado_por'], 'motivo' => (string)$f['motivo'],
              'qr_final' => $f['qr_final'] !== '' ? Personal::idMostrado((string)$f['qr_final']) : '', 'colaborador_id' => (int)($f['colaborador_id'] ?? 0)];
        if ($completa) $r['clabe'] = $clabe;
        if ($r['colaborador_id']) $r['colaborador'] = $asis->colaboradorBreve($r['colaborador_id']);
        if ($candidatos) {
            $c = $asis->candidatosRegistro((string)$f['nombre'], (string)$f['qr_pedido']);
            // La cuenta que tenía antes cada uno (sólo sus últimos 4 números): un cambio de cuenta salta a la vista
            foreach ($c as &$x) {
                $st = $this->pdo->prepare("SELECT clabe FROM asis_registros WHERE colaborador_id = ? AND estado = 'A' ORDER BY revisado DESC, id DESC LIMIT 1");
                $st->execute([(int)$x['id']]);
                $antes = (string)($st->fetchColumn() ?: '');
                $x['clabe_antes_fin'] = $antes !== '' ? substr($antes, -4) : '';
                $x['cambia_cuenta'] = $antes !== '' && $antes !== $clabe;
            }
            unset($x);
            $r['candidatos'] = $c;
        }
        return $r;
    }

    /**
     * REG_APROBAR {id, colaborador_id (0: es nuevo), planta_id y puesto (nuevo), cambiar_nombre (uno que ya existe: poner el
     * nombre del registro)}. Nuevo: se da de alta en Colaboradores con su QR (el reservado). Ya existe: conserva su QR (si no
     * tenía, recibe el reservado).
     */
    public function aprobar(array $p, array $usr): array {
        self::asegurar($this->pdo);
        $f = $this->pendiente((int)($p['id'] ?? 0));
        if (isset($f['status'])) return $f;
        $cid = (int)($p['colaborador_id'] ?? 0);
        // (CDU) el puesto se elige de la lista desplegable (regla puestosAvba), también si ya era colaborador (pedido del usuario: «Antes de
        // aprobar, me debe aparecer esa lista desplegable y poder seleccionar»)
        $puesto = trim((string)($p['puesto'] ?? ''));
        $lista = Planta::puestosAvba();
        if ($lista) {
            $elegido = '';
            foreach ($lista as $x) if ($puesto !== '' && textoEstandar($x) === textoEstandar($puesto)) $elegido = $x;
            if ($elegido === '') return self::error('Elige su puesto en la lista desplegable (' . implode(', ', $lista) . ').');
            $puesto = $elegido;
        }
        // Local o foráneo (el apoyo por día laborado es sólo de los foráneos: cuidado 35); sin el dato, no se cambia
        $foraneo = array_key_exists('foraneo', $p) && $p['foraneo'] !== '' && $p['foraneo'] !== null
                 ? in_array(textoEstandar((string)$p['foraneo']), ['1', 'F', 'FORANEO', 'TRUE'], true) : null;
        // (cuidado 37) el turno de día o de noche: obligatorio si su puesto lo tiene (Control de acceso, Paramédicos)
        $turno = null;
        if (Asistencia::conTurnos() && Asistencia::tieneTurno($puesto)) {
            $turno = Asistencia::turnoDeTexto($p['turno'] ?? '');
            if ($turno === null || $turno === '') return self::error('Elige su turno: de día o de noche (' . Asistencia::textoPuestosConTurno() . ' trabajan en uno de los dos).');
        }
        $asis = new Asistencia($this->pdo);
        $h = $asis->aprobarRegistro($cid, (string)$f['nombre'], (int)($p['planta_id'] ?? 0), $puesto,
                                    (string)$f['qr'], !empty($p['cambiar_nombre']), $usr, $foraneo, $turno);
        if (isset($h['error'])) return self::error($h['error']);
        $quien = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        $st = $this->pdo->prepare("UPDATE asis_registros SET estado = 'A', colaborador_id = ?, qr_final = ?, revisado = ?, revisado_por = ? WHERE id = ? AND estado = 'P'");
        $st->execute([(int)$h['id'], ControlAccesos::claveId((string)$h['qr']), date('Y-m-d H:i:s', ControlAccesos::ahora()), $quien, (int)$f['id']]);
        $qr = (string)$h['qr'];
        return ['status' => 'success', 'colaborador_id' => (int)$h['id'], 'qr' => $qr,
                'puesto' => (string)($h['puesto'] ?? ''), 'foraneo' => $foraneo, 'turno' => $turno,
                'message' => 'Aprobado: ' . $h['nombre'] . ($cid ? ' (ya era colaborador)' : ' quedó en Colaboradores') . (!empty($h['puesto']) ? ' como ' . ($lista ? $puesto : $h['puesto']) : '') .
                             ($turno ? ', turno de ' . mb_strtolower(Asistencia::TURNOS[$turno]) : '') .
                             ($foraneo === null ? '' : ($foraneo ? ' (foráneo)' : ' (local)')) .
                             ($qr !== '' ? (Planta::avbaDeLaBase() ? '. Su QR es el ' . $qr . '.' : ', con su QR de AVBA ' . $qr . ': ya sirve en la caseta.') : '.')
                             . (!empty($h['aviso']) ? ' ' . $h['aviso'] : '')];
    }

    /** REG_RECHAZAR {id, motivo}: no entra; se borran las fotos de su identificación y sus datos de salud y de la cuenta */
    public function rechazar(array $p, array $usr): array {
        self::asegurar($this->pdo);
        $f = $this->pendiente((int)($p['id'] ?? 0));
        if (isset($f['status'])) return $f;
        $motivo = mb_substr(trim((string)preg_replace('/\s+/u', ' ', (string)preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)($p['motivo'] ?? '')))), 0, 250);
        if (mb_strlen($motivo) < 3) return self::error('Escribe por qué no se aprueba (la persona lo ve en su teléfono).');
        $this->borrarArchivos([(string)$f['ident_frente'], (string)$f['ident_reverso']]);
        $quien = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        $this->pdo->prepare("UPDATE asis_registros SET estado = 'R', motivo = ?, revisado = ?, revisado_por = ?, sangre = '', altura = 0, peso = 0, ident_frente = '', ident_reverso = '', clabe = '', titular = ''
                             WHERE id = ? AND estado = 'P'")->execute([$motivo, date('Y-m-d H:i:s', ControlAccesos::ahora()), $quien, (int)$f['id']]);
        return ['status' => 'success', 'message' => 'Registro de ' . $f['nombre'] . ' no aprobado. Se borraron las fotos de su identificación y los datos de su cuenta; en su teléfono ve el motivo.'];
    }

    /** El registro por revisar, o la respuesta de error */
    private function pendiente(int $id): array {
        $st = $this->pdo->prepare("SELECT * FROM asis_registros WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return self::error('Ese registro ya no existe.');
        if ((string)$f['estado'] !== 'P') return self::error('Ese registro ya se revisó' . ($f['revisado_por'] !== '' ? ' (' . $f['revisado_por'] . ')' : '') . ': vuelve a cargar la lista.');
        return $f;
    }

    /** La foto de la identificación de un registro (descargar.php): Nómina y Administración AVBA. Ruta absoluta o null. */
    public static function rutaIdentificacion(PDO $pdo, int $id, string $lado, array $usr): ?string {
        if (!self::disponible() || !Asistencia::puedeAdministrar($usr)) return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT ident_frente, ident_reverso FROM asis_registros WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        $rel = $f ? (string)($lado === 'r' ? $f['ident_reverso'] : $f['ident_frente']) : '';
        if ($rel === '' || strpos($rel, '..') !== false || strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) !== 0) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        return is_file($abs) ? $abs : null;
    }

    /* ── Utilidades ─────────────────────────────────────────────────────────────── */

    /** Un nombre de persona: mayúsculas sin acentos (como los colaboradores), sin números; al menos dos palabras */
    private static function nombre($v): string {
        $s = mb_substr(textoEstandar(preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)$v)), 0, 150);
        $s = trim((string)preg_replace('/\s+/', ' ', str_replace(["\n", ',', '/', '_'], ' ', $s)));
        if (preg_match('/[0-9]/', $s) || !preg_match('/^[A-ZÑ][A-ZÑ .\-]*$/u', $s)) return '';
        $palabras = array_filter(explode(' ', $s), fn($w) => mb_strlen(trim($w, '.-')) >= 2);
        return count($palabras) >= 2 ? $s : '';
    }
    /** La altura en centímetros (120 a 230): «1.72», «1,72», «172», «172 cm» */
    public static function altura($v): int {
        if (!preg_match('/\d+(?:[.,]\d+)?/', (string)$v, $m)) return 0;
        $n = (float)str_replace(',', '.', $m[0]);
        $cm = (int)round($n < 3 ? $n * 100 : $n);
        return $cm >= 120 && $cm <= 230 ? $cm : 0;
    }
    /** El peso en kilos, con un decimal (30 a 250) */
    public static function peso($v): float {
        if (!preg_match('/\d+(?:[.,]\d+)?/', (string)$v, $m)) return 0.0;
        $n = round((float)str_replace(',', '.', $m[0]), 1);
        return $n >= 30 && $n <= 250 ? $n : 0.0;
    }
    /** El dígito de control de la CLABE (los 17 primeros por 3, 7, 1, 3, 7, 1…; cada producto módulo 10) */
    public static function clabeValida(string $c): bool {
        if (!preg_match('/^[0-9]{18}$/', $c)) return false;
        $w = [3, 7, 1]; $s = 0;
        for ($i = 0; $i < 17; $i++) $s += ((int)$c[$i] * $w[$i % 3]) % 10;
        return (10 - $s % 10) % 10 === (int)$c[17];
    }
    public static function banco(string $clabe): string {
        if (strlen($clabe) < 3) return '';
        $k = substr($clabe, 0, 3);
        return self::BANCOS[$k] ?? 'Banco con clave ' . $k;
    }
    private function primerNombre(string $n): string { return explode(' ', trim($n))[0] ?? $n; }

    private static function fotoMala(array $a, string $cual): string {
        $err = (int)($a['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_NO_FILE) return 'Falta la foto ' . $cual . ' de tu identificación.';
        if ($err !== UPLOAD_ERR_OK || empty($a['tmp_name'])) return 'No llegó completa la foto ' . $cual . ' de tu identificación: vuelve a intentarlo.';
        $m = ControlAccesos::fotoInvalida($a);
        return $m !== '' ? $m : '';
    }
    /** Guarda una foto de la identificación (a lo más 1800 px: que se lea bien) en registro/AAAA/MM/. La ruta relativa o ''. */
    private function guardarFoto(array $a, string $nombre, string $fecha): string {
        ControlAccesos::protegerCarpeta();
        $sub = self::CARPETA . '/' . substr($fecha, 0, 4) . '/' . substr($fecha, 5, 2) . '/';
        $dir = ControlAccesos::carpeta() . $sub;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return '';
        $hecho = comprimirImagen($a['tmp_name'], $dir . $nombre . '.jpg', 1800, 1800, 82);
        if ($hecho) return $sub . $hecho;
        // Sin GD: tal cual llegó (ya se revisó que es una foto)
        $info = @getimagesize($a['tmp_name']);
        $ext = ($info[2] ?? 0) === IMAGETYPE_PNG ? 'png' : (($info[2] ?? 0) === IMAGETYPE_WEBP ? 'webp' : 'jpg');
        if (!@move_uploaded_file($a['tmp_name'], $dir . $nombre . '.' . $ext) && !@copy($a['tmp_name'], $dir . $nombre . '.' . $ext)) return '';
        return $sub . $nombre . '.' . $ext;
    }
    private function borrarArchivos(array $rutas): void {
        foreach ($rutas as $rel) {
            if (is_string($rel) && $rel !== '' && strpos($rel, '..') === false && strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) === 0) @unlink(ControlAccesos::carpeta() . $rel);
        }
    }
    private static function error(string $m, int $codigo = 0): array { return ['status' => 'error', 'message' => $m] + ($codigo ? ['http' => $codigo] : []); }

    /** La carpeta de la planta para armar la dirección: la que manda la página (si parece una dirección de este sitio) o SITE_URL */
    private static function base(string $b): string {
        if (preg_match('#^https?://[A-Za-z0-9.\-]+(:[0-9]{1,5})?/[A-Za-z0-9._~/\-]*/$#', $b)) return $b;
        return defined('SITE_URL') ? rtrim((string)SITE_URL, '/') . '/' : '';
    }
    private static function ajuste(PDO $pdo, string $k): string {
        try {
            $st = $pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?");
            $st->execute([$k]);
            return (string)($st->fetchColumn() ?: '');
        } catch (\Throwable $e) { return ''; }
    }
    private static function poner(PDO $pdo, string $k, string $v): void {
        $pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")
            ->execute([$k, mb_substr($v, 0, 255)]);
    }
}
