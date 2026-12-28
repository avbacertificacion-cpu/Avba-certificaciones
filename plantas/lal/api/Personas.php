<?php
/**
 * La ficha de cada persona en la caseta (pedido del usuario: «Todas las personas deberán de tener una fotografía. En el
 * primer acceso se les tomará la fotografía para que en los consiguientes se muestre… para validar que sí sea esa persona»;
 * «al ingreso muestre claramente si se registró alguna incidencia…; rojo… si se vetó a la persona… negar el acceso»).
 *
 *  · FOTOGRAFÍA (tabla personal_fotos): la toma la caseta la PRIMERA vez que pasa la credencial de alguien de la base que no
 *    tiene (llega por la cola del teléfono, también sin señal) y en las siguientes lecturas se muestra para validar que sea
 *    esa persona. Se sube UNA sola vez: una persona tiene una foto vigente (llave única clave + vigente) y si dos tabletas
 *    la toman a la vez se queda la primera. Administración o la planta la pueden quitar (una foto mal tomada): se vuelve a
 *    pedir. No es la foto de la credencial (ésa nunca sale del teléfono: cuidado 7).
 *    Una foto tomada en un DÍA OMITIDO (api/Omitidos.php: pruebas) no cuenta: no se enseña, no viaja a las tabletas y la
 *    caseta la vuelve a pedir; al llegar la nueva, la omitida deja de estar vigente (queda en el historial). Si se vuelve a
 *    contar el periodo y no se le tomó otra, se vuelve a enseñar.
 *  · VETOS (tabla personal_vetos): Administración o la planta le niegan el acceso a una persona (motivo obligatorio y, si
 *    se quiere, hasta qué día). La caseta no registra su ENTRADA: pinta la pantalla en rojo, «ACCESO NEGADO», y anota el
 *    intento como incidencia (VETADO). Su salida sí se registra. Una persona tiene un solo veto vigente.
 *  · Para los teléfonos (paraTelefono, en la consulta de cada minuto ACCESOS_ALERTAS_16H): quién tiene foto, los vetos
 *    vigentes y las incidencias de los últimos DIAS_INC días, sólo lo que le falta a cada teléfono, para avisar en cada
 *    lectura aunque no haya señal (como las observaciones).
 * Todo por la llave de la base: el ID sin ceros a la izquierda (ControlAccesos::claveId).
 */
class Personas {
    public const DIAS_INC = 365;                    // las incidencias de un año viajan a los teléfonos (se ven en cada lectura)
    /** Los intentos que anota la caseta sola y que NO viajan como incidencias de la persona (no la pintan en amarillo ni en morado): entrar
     *  sin IMSS o SUA (la ruta crítica) y con «ACCESO DENEGADO» en la base (CDU): cuando el cliente lo corrija, no deben seguir avisando. */
    private const SIN_INTENTOS = "tipo NOT IN ('" . ControlAccesos::INC_RUTA . "', '" . ControlAccesos::INC_DENEGADO . "')";
    public const POR_OMITIDA = 'DÍA OMITIDO: SE TOMÓ OTRA';   // quitada_por de la foto de un día omitido que reemplazó otra

    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        self::asegurar($pdo);
    }

    /** Las tablas nacen completas (el hosting no deja ALTER). vigente 1 | NULL: una sola foto y un solo veto vigente por persona. */
    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (!empty($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_fotos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               clave          VARCHAR(32)  NOT NULL,
               codigo         VARCHAR(32)  NOT NULL DEFAULT '',
               foto           VARCHAR(255) NOT NULL,
               foto_mini      VARCHAR(255) NOT NULL DEFAULT '',
               tomada         DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               vigente        TINYINT(1)   NULL DEFAULT 1,
               quitada        DATETIME     NULL,
               quitada_por    VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               UNIQUE KEY uk_vigente (clave, vigente)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_vetos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               clave          VARCHAR(32)  NOT NULL,
               codigo         VARCHAR(32)  NOT NULL DEFAULT '',
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               motivo         VARCHAR(500) NOT NULL,
               hasta          DATE         NULL,
               creado         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               vigente        TINYINT(1)   NULL DEFAULT 1,
               quitado        DATETIME     NULL,
               quitado_por    VARCHAR(150) NOT NULL DEFAULT '',
               quitado_motivo VARCHAR(300) NOT NULL DEFAULT '',
               UNIQUE KEY uk_vigente (clave, vigente),
               KEY idx_clave (clave)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    private static function ahoraTxt(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private static function quien(array $usr): string { return mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150); }
    /** El ID como viene en la base («287» → «00287»); si no está en ella, como llegó */
    private function codigoDeBase(string $codigo): string {
        $st = $this->pdo->prepare("SELECT codigo FROM personal WHERE clave = ? LIMIT 1");
        $st->execute([ControlAccesos::claveId($codigo)]);
        $c = $st->fetchColumn();
        return $c !== false && $c !== '' ? (string)$c : $codigo;
    }

    /* ══ Fotografía ═══════════════════════════════════════════════════════ */

    /**
     * PERSONA_FOTO (la caseta, Administración y la planta; por la cola del teléfono, también con la llave de subida): la
     * fotografía de una persona de la base que todavía no tiene. Si ya tiene (otra tableta la tomó antes) se queda la
     * primera y se responde ya_tenia: el teléfono la saca de su cola. Un reenvío del mismo uid no la duplica.
     */
    public function fotoSubir(array $p, array $archivo, array $usr): array {
        if (!ControlAccesos::esCaseta($usr) && !Personal::puedeAdministrar($usr)) return ['status' => 'error', 'message' => 'Esta cuenta no toma fotografías.'];
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Fotografía sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM personal_fotos WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];

        $codigo = Personal::limpiarId($p['codigo'] ?? '');
        $clave = ControlAccesos::claveId($codigo);
        if ($clave === '') return ['status' => 'error', 'message' => 'Falta el ID de la persona.'];
        $nombre = Personal::nombreDe($this->pdo, $codigo);
        if ($nombre !== '') $codigo = $this->codigoDeBase($codigo);
        if ($nombre === '') return ['status' => 'error', 'codigo' => 'NO_BASE', 'message' => 'El ID ' . Personal::idMostrado($codigo) . ' no está en la base del personal: la fotografía sólo se guarda de las personas de la base.'];
        // (TMZ, cuidado 59) Sin fotografías: la que manda un equipo con la página de antes no se guarda; sólo su aviso, para que la saque de su cola
        if (!Planta::fotografias()) {
            $this->pdo->prepare("INSERT INTO personal_fotos (uid, clave, codigo, foto, foto_mini, tomada, recibido, usuario, usuario_nombre, vigente, quitada, quitada_por)
                                 VALUES (?, ?, ?, '', '', ?, ?, ?, ?, NULL, ?, ?)")
                ->execute([$uid, $clave, $codigo, self::ahoraTxt(), self::ahoraTxt(), mb_substr((string)($usr['usuario'] ?? ''), 0, 50), self::quien($usr), self::ahoraTxt(), 'SIN FOTOGRAFÍAS']);
            return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'ya_tenia' => true, 'message' => 'En esta planta ya no se toman fotografías: no se guardó.'];
        }
        if ($f = $this->fotoVigente($clave)) {
            return ['status' => 'success', 'id' => (int)$f['id'], 'ya_tenia' => true, 'message' => $nombre . ' ya tenía fotografía: se queda la primera.'];
        }
        if (empty($archivo['tmp_name']) || (int)($archivo['error'] ?? 1) !== UPLOAD_ERR_OK) return ['status' => 'error', 'message' => 'No llegó la fotografía.'];
        if ($mal = ControlAccesos::fotoInvalida($archivo)) return ['status' => 'error', 'message' => $mal];
        $tomada = (string)($p['capturado'] ?? '');
        $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/', $tomada) ? strtotime($tomada) : false;
        if ($t === false || $t > ControlAccesos::ahora() + 900 || $t < ControlAccesos::ahora() - 30 * 86400) $t = ControlAccesos::ahora();
        $g = ControlAccesos::guardarFoto($archivo, $uid, date('Y-m-d', $t), 'personas');
        if (!$g) return ['status' => 'error', 'message' => 'No se pudo guardar la fotografía en el servidor.'];
        $tomadaTxt = date('Y-m-d H:i:s', $t);
        try {
            $this->retirarOmitida($clave);                                // la de un día omitido deja su lugar a ésta
            $this->pdo->prepare(
                "INSERT INTO personal_fotos (uid, clave, codigo, foto, foto_mini, tomada, recibido, usuario, usuario_nombre, vigente)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
                ->execute([$uid, $clave, $codigo, $g[0], $g[1], $tomadaTxt, self::ahoraTxt(),
                           mb_substr((string)($usr['usuario'] ?? ''), 0, 50), self::quien($usr)]);
        } catch (\PDOException $e) {
            if ($e->getCode() !== '23000') throw $e;
            $this->borrarArchivos($g);
            $ya->execute([$uid]);                                         // el mismo envío llegó dos veces a la vez
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            $f = $this->fotoVigente($clave);                              // otra tableta la tomó al mismo tiempo: se queda la primera
            return ['status' => 'success', 'id' => (int)($f['id'] ?? 0), 'ya_tenia' => true, 'message' => $nombre . ' ya tenía fotografía: se queda la primera.'];
        }
        $id = (int)$this->pdo->lastInsertId();
        // Tomada en un día omitido (pruebas): se guarda, pero no cuenta. El teléfono no se queda con ella y la volverá a pedir.
        if (Planta::fichaPersona() && Omitidos::omitido($this->pdo, $tomadaTxt))
            return ['status' => 'success', 'id' => $id, 'omitida' => true,
                    'message' => 'La fotografía de ' . $nombre . ' se tomó en un periodo omitido (pruebas): no se enseña y se le volverá a pedir.'];
        return ['status' => 'success', 'id' => $id, 'message' => 'Fotografía de ' . $nombre . ' guardada.'];
    }

    /** La foto vigente de una persona tomada en un periodo omitido deja de estar vigente (al llegar otra). Queda en el historial. */
    private function retirarOmitida(string $clave): void {
        if (!Planta::fichaPersona()) return;                             // (sólo con la ficha de la persona: CDU)
        $en = Omitidos::en($this->pdo, 'tomada');
        if ($en === '0') return;
        $this->pdo->prepare("UPDATE personal_fotos SET vigente = NULL, quitada = ?, quitada_por = ? WHERE clave = ? AND vigente = 1 AND $en")
            ->execute([self::ahoraTxt(), self::POR_OMITIDA, $clave]);
    }

    /** PERSONA_FOTO_QUITAR (Administración, la planta y la caseta): una foto mal tomada. La próxima vez que pase su credencial se le
     *  pide otra (o la caseta se la toma en ese momento: «Cambiar la fotografía» de «Buscar persona»). */
    public function fotoQuitar(array $p, array $usr): array {
        // Administración, el administrador de la planta y el guardia (pedido del usuario: «El perfil de guardia deberá también poder…
        // realizar la eliminación de la fotografía para cambiarla por una nueva»: la caseta la quita y toma otra en ese momento)
        if (!Personal::puedeAdministrar($usr) && !ControlAccesos::esCaseta($usr)) return ['status' => 'error', 'message' => 'Sólo Administración, el administrador de la planta y la caseta quitan una fotografía.'];
        $st = $this->pdo->prepare("SELECT * FROM personal_fotos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f || (int)$f['vigente'] !== 1) return ['status' => 'success', 'message' => 'Esa fotografía ya no estaba.'];
        $this->pdo->prepare("UPDATE personal_fotos SET vigente = NULL, quitada = ?, quitada_por = ? WHERE id = ?")
            ->execute([self::ahoraTxt(), self::quien($usr), (int)$f['id']]);
        return ['status' => 'success', 'message' => 'Se quitó la fotografía: la caseta pedirá otra la próxima vez que pase su credencial.'];
    }

    /** «No se tomó en un día omitido» (SQL), sólo en la planta con la ficha de la persona (CDU); en ATC, como siempre: «1=1» */
    private function sinOmitidas(): string {
        if (!Planta::fotografias()) return '1=0';                         // (TMZ, cuidado 59) sin fotografías: ninguna cuenta ni se entrega
        return Planta::fichaPersona() ? Omitidos::fuera($this->pdo, 'tomada') : '1=1';
    }

    /** Su foto vigente, si no se tomó en un día omitido (ésa no cuenta: se le vuelve a pedir) */
    private function fotoVigente(string $clave): ?array {
        $st = $this->pdo->prepare("SELECT * FROM personal_fotos WHERE clave = ? AND vigente = 1 AND " . $this->sinOmitidas());
        $st->execute([$clave]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }


    private function borrarArchivos(array $g): void {
        foreach ($g as $rel) if (is_string($rel) && $rel !== '' && strpos($rel, '..') === false) @unlink(ControlAccesos::carpeta() . $rel);
    }

    /** La foto (o su miniatura) para descargar.php: la caseta, Administración, la planta y el servicio médico; sólo la vigente
        (y no la de un día omitido). */
    public function rutaFoto(int $id, bool $mini, ?array $usr): ?string {
        if (!$usr || !(ControlAccesos::esCaseta($usr) || Personal::puedeAdministrar($usr) || Medico::esMedico($usr))) return null;
        $st = $this->pdo->prepare("SELECT foto, foto_mini FROM personal_fotos WHERE id = ? AND vigente = 1 AND " . $this->sinOmitidas());
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        $rel = ($mini && $f['foto_mini'] !== '') ? $f['foto_mini'] : $f['foto'];
        if ($rel === '' || strpos($rel, '..') !== false) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        return is_file($abs) ? $abs : null;
    }

    /* ══ Vetos ════════════════════════════════════════════════════════════ */

    /** ¿Puede vetar? Administración, el administrador de la planta y el guardia de la caseta (pedido del usuario: «El guardia también
     *  debe poder vetar a una persona en esa misma pantalla de búsqueda»). */
    public static function puedeVetar(?array $usr): bool {
        return Personal::puedeAdministrar($usr) || ControlAccesos::esCaseta($usr);
    }
    /** ¿Puede quitar este veto ($v: su renglón de personal_vetos)? Administración y la planta, cualquiera; el guardia, sólo los que
     *  puso con su cuenta (para corregir un error): los que puso Administración o la planta no los quita la caseta. */
    public static function puedeQuitarVeto(?array $usr, array $v): bool {
        if (Personal::puedeAdministrar($usr)) return true;
        return ControlAccesos::esCaseta($usr) && (string)($v['usuario'] ?? '') !== '' && (string)$v['usuario'] === (string)($usr['usuario'] ?? '');
    }

    /** VETO_AGREGAR (Administración, la planta y el guardia): negarle el acceso a una persona. Motivo obligatorio; «hasta» opcional (incluido). */
    public function vetar(array $p, array $usr): array {
        // Sólo en la planta con la ficha de la persona (CDU): en ATC la caseta no niega la entrada a nadie
        if (!Planta::fichaPersona()) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no se usan los vetos.'];
        if (!self::puedeVetar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración, el administrador de la planta y la caseta pueden vetar a una persona.'];
        $codigo = Personal::limpiarId($p['codigo'] ?? '');
        $clave = ControlAccesos::claveId($codigo);
        if ($clave === '') return ['status' => 'error', 'message' => 'Escribe el ID de la persona.'];
        $motivo = mb_substr(trim((string)preg_replace('/\s+/', ' ', (string)($p['motivo'] ?? ''))), 0, 500);
        if (mb_strlen($motivo) < 3) return ['status' => 'error', 'message' => 'Escribe el motivo del veto (lo verá la caseta).'];
        $hasta = null;
        if (trim((string)($p['hasta'] ?? '')) !== '') {
            $hasta = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$p['hasta']) && strtotime((string)$p['hasta']) ? (string)$p['hasta'] : '';
            if ($hasta === '') return ['status' => 'error', 'message' => 'La fecha «hasta» no es válida.'];
            if ($hasta < self::hoy()) return ['status' => 'error', 'message' => 'La fecha «hasta» ya pasó.'];
        }
        $nombre = Personal::nombreDe($this->pdo, $codigo);
        $codigo = $this->codigoDeBase($codigo);
        $this->vencidos();
        try {
            $this->pdo->prepare(
                "INSERT INTO personal_vetos (clave, codigo, nombre, motivo, hasta, creado, usuario, usuario_nombre, vigente)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)")
                ->execute([$clave, $codigo, $nombre, $motivo, $hasta, self::ahoraTxt(), mb_substr((string)($usr['usuario'] ?? ''), 0, 50), self::quien($usr)]);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') return ['status' => 'error', 'message' => 'Esa persona ya está vetada.'];
            throw $e;
        }
        $quien = ($nombre !== '' ? $nombre . ' (ID ' . Personal::idMostrado($codigo) . ')' : 'El ID ' . Personal::idMostrado($codigo));
        return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(),
                'message' => $quien . ' quedó vetado' . ($hasta ? ' hasta el ' . date('d/m/Y', strtotime($hasta)) : '') . ': la caseta le negará la entrada.'];
    }

    /** VETO_QUITAR (Administración y la planta, cualquiera; el guardia, los que él puso). Queda en el historial con quién lo quitó y por qué. */
    public function quitarVeto(array $p, array $usr): array {
        if (!self::puedeVetar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración, el administrador de la planta y la caseta pueden quitar un veto.'];
        $st = $this->pdo->prepare("SELECT * FROM personal_vetos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $v = $st->fetch(PDO::FETCH_ASSOC);
        if (!$v || (int)$v['vigente'] !== 1) return ['status' => 'success', 'message' => 'Ese veto ya no estaba vigente.'];
        if (!self::puedeQuitarVeto($usr, $v)) return ['status' => 'error', 'message' => 'Ese veto lo puso ' . ((string)$v['usuario_nombre'] !== '' ? (string)$v['usuario_nombre'] : 'otra cuenta') .
            ': sólo esa cuenta, Administración o el administrador de la planta lo quitan.'];
        $this->pdo->prepare("UPDATE personal_vetos SET vigente = NULL, quitado = ?, quitado_por = ?, quitado_motivo = ? WHERE id = ?")
            ->execute([self::ahoraTxt(), self::quien($usr), mb_substr(trim((string)($p['motivo'] ?? '')), 0, 300), (int)$v['id']]);
        return ['status' => 'success', 'message' => 'Se quitó el veto' . ($v['nombre'] !== '' ? ' de ' . $v['nombre'] : '') . ': ya puede entrar.'];
    }

    /** Los vetos que ya pasaron su fecha «hasta» dejan de estar vigentes (así la persona se puede volver a vetar). */
    private function vencidos(): void {
        $this->pdo->prepare("UPDATE personal_vetos SET vigente = NULL, quitado = CONCAT(hasta, ' 23:59:59'), quitado_por = 'Venció' WHERE vigente = 1 AND hasta IS NOT NULL AND hasta < ?")
            ->execute([self::hoy()]);
    }

    /** El veto vigente de una persona (con su fecha «hasta» todavía por llegar), o null. */
    public static function vetoDe(PDO $pdo, string $clave): ?array {
        if ($clave === '') return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT * FROM personal_vetos WHERE clave = ? AND vigente = 1 AND (hasta IS NULL OR hasta >= ?)");
        $st->execute([$clave, self::hoy()]);
        $v = $st->fetch(PDO::FETCH_ASSOC);
        return $v ? self::filaVeto($v) : null;
    }

    private static function filaVeto(array $v): array {
        return ['id' => (int)$v['id'], 'codigo' => (string)$v['codigo'], 'clave' => (string)$v['clave'], 'nombre' => (string)$v['nombre'],
                'motivo' => (string)$v['motivo'], 'hasta' => (string)($v['hasta'] ?? ''), 'creado' => (string)$v['creado'], 'por' => (string)$v['usuario_nombre'],
                'vigente' => (int)($v['vigente'] ?? 0) === 1 && (($v['hasta'] ?? '') === '' || $v['hasta'] === null || (string)$v['hasta'] >= self::hoy()),
                'quitado' => (string)($v['quitado'] ?? ''), 'quitado_por' => (string)$v['quitado_por'], 'quitado_motivo' => (string)$v['quitado_motivo']];
    }

    /** VETOS_LISTAR (Administración y la planta): los vigentes y los quitados de los últimos 90 días, con el nombre de la base. */
    public function vetos(array $usr): array {
        if (!Personal::puedeAdministrar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración y el administrador de la planta.'];
        $this->vencidos();
        $st = $this->pdo->prepare("SELECT * FROM personal_vetos WHERE vigente = 1 OR quitado >= ? ORDER BY vigente DESC, creado DESC LIMIT 300");
        $st->execute([date('Y-m-d', ControlAccesos::ahora() - 90 * 86400)]);
        $l = array_map([self::class, 'filaVeto'], $st->fetchAll(PDO::FETCH_ASSOC));
        foreach ($l as &$v) { $n = Personal::nombreDe($this->pdo, $v['codigo']); if ($n !== '') $v['nombre'] = $n; }
        unset($v);
        return ['status' => 'success', 'vetos' => $l];
    }

    /* ══ Para «Buscar persona» (ACCESOS_PERSONA) ════════════════════════════ */

    public function dePersona(string $clave, array $usr): array {
        $f = $this->fotoVigente($clave);
        $st = $this->pdo->prepare("SELECT * FROM personal_vetos WHERE clave = ? ORDER BY creado DESC, id DESC LIMIT 50");
        $st->execute([$clave]);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $vetos = array_map([self::class, 'filaVeto'], $filas);
        $veto = null;
        foreach ($vetos as $i => $v) if ($v['vigente']) { $veto = $v + ['puede_quitar' => self::puedeQuitarVeto($usr, $filas[$i])]; break; }
        $admin = Personal::puedeAdministrar($usr);
        return ['foto' => $f ? ['id' => (int)$f['id'], 'tomada' => (string)$f['tomada'], 'por' => (string)$f['usuario_nombre']] : null,
                'veto' => $veto, 'vetos' => $vetos, 'puede_vetar' => self::puedeVetar($usr), 'puede_quitar_foto' => $admin];
    }

    /* ══ Para los teléfonos (la consulta de cada minuto) ═══════════════════ */

    /**
     * Sólo lo que le falta a cada teléfono (como las observaciones): con la versión que tiene («cuántas.mayor id.suma de ids»)
     * y su id más alto, se le mandan las nuevas; si se quitó algo (o se omitió un día), la lista completa; si nada cambió,
     * sólo «sin cambios». fotos: [clave, id] de quien tiene foto (sin las de un día omitido: al omitirlo cambia la versión y
     * el teléfono recibe la lista completa, sin ellas). vetos: los vigentes (pocos: van completos si cambiaron).
     * incp: las incidencias con ID de los últimos DIAS_INC días.
     */
    public function paraTelefono(array $p): array {
        $out = [];
        if (isset($p['fotos_v'])) {
            $cf = "vigente = 1 AND " . $this->sinOmitidas();
            $a = $this->pdo->query("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM personal_fotos WHERE $cf")->fetch(PDO::FETCH_NUM);
            $out += $this->sincronizar('fotos', $a, (string)$p['fotos_v'], (int)($p['fotos_desde'] ?? 0),
                fn($desde) => $this->listaFotos("$cf AND id > " . (int)$desde),
                fn() => $this->listaFotos($cf));
        }
        if (isset($p['vetos_v'])) {
            $this->vencidos();
            $a = $this->pdo->query("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM personal_vetos WHERE vigente = 1")->fetch(PDO::FETCH_NUM);
            $v = (int)$a[0] . '.' . (int)$a[1] . '.' . (int)$a[2];
            $out += (string)$p['vetos_v'] === $v ? ['vetos_v' => $v, 'vetos_sin_cambios' => true]
                  : ['vetos_v' => $v, 'vetos' => array_map(fn($x) => array_intersect_key(self::filaVeto($x), array_flip(['id', 'codigo', 'nombre', 'motivo', 'hasta', 'creado', 'por'])),
                                                           $this->pdo->query("SELECT * FROM personal_vetos WHERE vigente = 1 ORDER BY id")->fetchAll(PDO::FETCH_ASSOC))];
        }
        if (isset($p['incp_v'])) {
            ControlAccesos::asegurarIncidencias($this->pdo);
            // (sin el intento de entrar sin IMSS o SUA —la ruta crítica, CDU—: cuando el cliente le ponga su IMSS, no debe seguir en amarillo;
            // tampoco el de entrar con «ACCESO DENEGADO» en la base: cuando el cliente lo quite, no debe seguir en amarillo ni en morado)
            $cond = "codigo <> '' AND " . self::SIN_INTENTOS . " AND fecha >= '" . date('Y-m-d', ControlAccesos::ahora() - self::DIAS_INC * 86400) . "' AND " . Omitidos::fuera($this->pdo);
            $a = $this->pdo->query("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM accesos_incidencias WHERE $cond")->fetch(PDO::FETCH_NUM);
            $out += $this->sincronizar('incp', $a, (string)$p['incp_v'], (int)($p['incp_desde'] ?? 0),
                fn($desde) => $this->listaInc("$cond AND id > " . (int)$desde),
                fn() => $this->listaInc($cond));
        }
        return $out;
    }

    /**
     * Lo de UNA persona con el formato de lo que tienen los teléfonos (la consulta en línea, cuidado 25: ControlAccesos::personaEnLinea):
     * foto, el id de su fotografía vigente (0 si no tiene; la de un día omitido no cuenta); veto, el vigente (con su fecha «hasta» por
     * llegar) o null; inc, sus incidencias de los últimos DIAS_INC días. $raw: el ID como llegó; $clave: sin ceros a la izquierda.
     */
    public function paraTelefonoDe(string $raw, string $clave): array {
        $f = $this->fotoVigente($clave);
        $v = self::vetoDe($this->pdo, $clave);
        ControlAccesos::asegurarIncidencias($this->pdo);
        $cond = "codigo <> '' AND " . self::SIN_INTENTOS . " AND fecha >= " . $this->pdo->quote(date('Y-m-d', ControlAccesos::ahora() - self::DIAS_INC * 86400))
              . " AND (codigo = " . $this->pdo->quote($raw) . " OR TRIM(LEADING '0' FROM codigo) = " . $this->pdo->quote($clave) . ") AND " . Omitidos::fuera($this->pdo);
        $inc = array_values(array_filter($this->listaInc($cond), fn($x) => ControlAccesos::claveId($x['codigo']) === $clave));
        return ['foto' => $f ? (int)$f['id'] : 0,
                'veto' => $v ? array_intersect_key($v, array_flip(['id', 'codigo', 'nombre', 'motivo', 'hasta', 'creado', 'por'])) : null,
                'inc' => $inc];
    }

    private function sincronizar(string $k, array $a, string $tiene, int $desde, callable $nuevas, callable $todas): array {
        $v = (int)$a[0] . '.' . (int)$a[1] . '.' . (int)$a[2];
        if ($tiene === $v) return [$k . '_v' => $v, $k . '_sin_cambios' => true];
        $p = explode('.', $tiene);
        if (count($p) === 3 && $desde > 0 && (int)$p[1] === $desde) {
            $l = $nuevas($desde);
            $suma = array_sum(array_map(fn($x) => (int)(is_array($x) && isset($x['id']) ? $x['id'] : $x[1]), $l));
            if ((int)$p[0] + count($l) === (int)$a[0] && (int)$p[2] + $suma === (int)$a[2]) return [$k . '_v' => $v, $k . '_nuevas' => $l];
        }
        return [$k . '_v' => $v, $k => $todas()];
    }

    /** [clave, id] de cada foto vigente */
    private function listaFotos(string $cond): array {
        return array_map(fn($r) => [(string)$r[0], (int)$r[1]], $this->pdo->query("SELECT clave, id FROM personal_fotos WHERE $cond ORDER BY id")->fetchAll(PDO::FETCH_NUM));
    }

    /** Lo que el teléfono necesita de cada incidencia (el nombre de la persona lo pone su copia de la base). Las del supervisor
        (api/IncidenciasSupervisor.php) llevan el nombre de su tipo (tn: sus opciones son una regla de la planta) y sup. */
    private function listaInc(string $cond): array {
        return array_map(fn($f) => ['id' => (int)$f['id'], 'uid' => (string)$f['uid'], 'codigo' => (string)$f['codigo'], 'tipo' => (string)$f['tipo'],
                                    'detalle' => (string)$f['detalle'], 'capturado' => (string)$f['capturado'], 'por' => (string)$f['usuario_nombre']]
                                   + ((string)$f['origen'] === IncidenciasSupervisor::ORIGEN ? ['tn' => ControlAccesos::nombreIncidencia((string)$f['tipo']), 'sup' => 1] : []),
                         $this->pdo->query("SELECT id, uid, codigo, tipo, detalle, capturado, usuario_nombre, origen FROM accesos_incidencias WHERE $cond ORDER BY id")->fetchAll(PDO::FETCH_ASSOC));
    }
}
