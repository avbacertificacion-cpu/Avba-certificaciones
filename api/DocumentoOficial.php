<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Entrar con un documento oficial: la INE, la licencia o el pasaporte (TMZ)

   Pedido del usuario (22/12/2026): «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí
   pasaporte, con eso evitamos generar qr»; respondió que sí a: la INE como principal, la licencia y el pasaporte como alternativas y el
   QR sólo de respaldo. Sólo en la planta con la regla tarjeta.documentoOficial (disponible).

   · La cámara de la caseta lee los renglones de abajo de la INE o del pasaporte (js/documento/) o el código de la licencia y la TABLETA
     decide de quién es: por la LIGA que ya tiene ese documento o, la primera vez, por el nombre: si en la base hay una sola persona con
     ese nombre, es ella (y se liga sola); si no, el guardia dice de quién es (accesos.html, js/documento/mrz.js: quien).
   · Una LIGA es la HUELLA del documento (SHA-256, repetida mil veces, del número y sus fechas con una sal propia de la planta, 24 letras;
     js/documento/mrz.js: huella) y el ID de la persona. El número, el nombre, la fecha de nacimiento y la imagen del documento NUNCA
     llegan aquí ni se guardan en ningún lado.
   · Un documento es de UNA persona (uq_vigente); una persona puede tener varios (su INE y su licencia; la INE nueva). El de alguien
     dado de baja o que ya no está en la base pasa a quien se registró después con ese nombre. Quitar una liga la deja en el historial y
     el sistema ya no la vuelve a poner solo (bloqueada): sólo el guardia, si dice que sí es de esa persona.
   · La liga guarda cómo se llamaba la persona en la base: si a ese ID le ponen el nombre de OTRA (no una corrección), deja de abrir.
   · Un código (la licencia) no trae el nombre: no se le pasa a otra persona sin quitárselo antes, y si ya se ligó a dos distintas, ese
     código no dice quién es y no se vuelve a ligar.
   · Las tabletas las tienen todas para que sirva sin señal: viajan con la consulta de cada minuto (paraTelefono), sólo si cambiaron. Con
     ellas va, de quien tiene su CURP registrada, una marca de su fecha de nacimiento (no la fecha): si dos personas se llaman igual, la
     del documento dice cuál es; y si no coincide, no se liga sola.
   Cuidado 53.
   ══════════════════════════════════════════════════════════════ */
final class DocumentoOficial {
    public const TIPOS = ['INE' => 'INE', 'PASAPORTE' => 'Pasaporte', 'LICENCIA' => 'Licencia', 'ID' => 'Identificación', 'OTRO' => 'Otro documento'];
    public const VIA = ['nombre' => 'la reconoció el sistema por su nombre', 'guardia' => 'la ligó'];
    public const POR_PERSONA = 12;       // cuántos documentos vigentes puede tener una persona (nadie tiene tantos: evita llenar la lista)
    public const LOTE = 50;

    public static function disponible(): bool { return Planta::documentoOficial(); }
    /** La caseta, el administrador de la planta y Administración AVBA */
    public static function puede(array $usr): bool { return ControlAccesos::esCaseta($usr) || in_array($usr['rol'] ?? '', ['ADMIN', 'PLANTA'], true); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        Personal::asegurarTablas($pdo);                       // la base y ca_ajustes: en una planta recién instalada todavía no existen
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_documentos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               huella         CHAR(24)     NOT NULL,
               clave          VARCHAR(32)  NOT NULL,
               codigo         VARCHAR(32)  NOT NULL,
               tipo           VARCHAR(12)  NOT NULL DEFAULT 'OTRO',
               via            VARCHAR(12)  NOT NULL DEFAULT '',
               creado         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               rol            VARCHAR(20)  NOT NULL DEFAULT '',
               vigente        TINYINT      NULL DEFAULT 1,
               quitado        DATETIME     NULL,
               quitado_por    VARCHAR(150) NOT NULL DEFAULT '',
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               bloqueada      TINYINT      NOT NULL DEFAULT 0,
               UNIQUE KEY uq_vigente (huella, vigente),
               KEY idx_clave (clave),
               KEY idx_huella (huella)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }
    private static function ahoraTxt(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private static function quien(array $usr): string { return mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150); }

    /** La sal de la planta (se crea la primera vez): con ella la huella de un documento es distinta en cada planta y no se puede buscar en una tabla */
    public static function sal(PDO $pdo): string {
        self::asegurar($pdo);
        $lee = fn() => (string)($pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'docof_sal'")->fetchColumn() ?: '');
        $s = $lee();
        if ($s !== '') return $s;
        $pdo->prepare("INSERT IGNORE INTO ca_ajustes (clave, valor, actualizado) VALUES ('docof_sal', ?, NOW())")->execute([bin2hex(random_bytes(16))]);
        return $lee();
    }

    /** ¿Sigue siendo de alguien? El de quien está dado de baja en el control documental (o su empresa está desactivada), o ya no está en la
        base, queda libre: puede pasar a su registro nuevo */
    private static function libre(PDO $pdo, string $clave): bool {
        $st = $pdo->prepare("SELECT COUNT(*) FROM personal WHERE clave = ?");
        $st->execute([$clave]);
        if (!(int)$st->fetchColumn()) return true;
        $q = Requisitos::de($pdo, [$clave])[$clave] ?? [];
        return isset($q['db']) && $q['db'] !== Documental::BD_LISTA;
    }

    /** ¿La persona sigue siendo la de la liga? (cómo se llamaba en la base al ligarla y cómo se llama ahora) */
    private static function esLaMisma(string $alLigar, ?string $ahora): bool {
        return $ahora !== null && ($alLigar === '' || $alLigar === $ahora || Personal::correccionDeNombre($alLigar, $ahora));
    }

    /**
     * DOCOF_LIGAR {ligas: [{h, tipo, codigo, via, mover?, cod?: es un código}]} (hasta LOTE): el documento con esa huella es de esa persona. Lo manda la
     * tableta (también lo que quedó sin señal: repetirlo no cambia nada). Con el documento de otra persona: sólo si ese otro ya no está
     * (libre) o si el guardia lo dijo (mover: la INE o el pasaporte; el código de una licencia, no). Responde por huella: ok | otra (de quién
     * es; pasar: si se puede mover) | quitada (el guardia se lo había quitado: el sistema solo no lo regresa) | error.
     */
    public static function ligar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($usr)) return ['status' => 'error', 'message' => 'Tu cuenta no liga documentos.'];
        self::asegurar($pdo);
        $l = $p['ligas'] ?? [$p];
        if (is_string($l)) $l = json_decode($l, true);
        if (!is_array($l) || !$l) return ['status' => 'error', 'message' => 'Falta el documento.'];
        $res = []; $cambio = 0; $ultimo = null;
        foreach (array_slice(array_values($l), 0, self::LOTE) as $x) {
            $r = self::ligarUno($pdo, is_array($x) ? $x : [], $usr);
            $res[] = $r;
            if (!empty($r['nueva'])) $cambio++;
            $ultimo = $r;
        }
        $mal = array_values(array_filter($res, fn($r) => $r['res'] !== 'ok'));
        if (count($res) === 1 && $mal) return ['status' => 'error', 'message' => $mal[0]['message'], 'codigo' => strtoupper($mal[0]['res']), 'res' => $res];
        return ['status' => 'success', 'ligadas' => $cambio, 'res' => $res, 'message' => $ultimo['message'] ?? ''];
    }
    private static function ligarUno(PDO $pdo, array $x, array $usr): array {
        $h = strtolower((string)($x['h'] ?? ''));
        $r = ['h' => $h, 'res' => 'error', 'message' => 'Ese documento no se leyó bien.'];
        if (!preg_match('/^[0-9a-f]{24}$/', $h)) return $r;
        $clave = ControlAccesos::claveId(Personal::limpiarId($x['codigo'] ?? ''));
        $st = $pdo->prepare("SELECT clave, codigo, nombre FROM personal WHERE clave = ?");
        $st->execute([$clave]);
        $pe = $st->fetch(PDO::FETCH_ASSOC);
        if (!$pe) return ['res' => 'error', 'message' => 'Esa persona no está en la base del personal.'] + $r;
        $carnet = Planta::textoCarnet((string)$pe['codigo']);
        $tipo = isset(self::TIPOS[$x['tipo'] ?? '']) ? (string)$x['tipo'] : 'OTRO';
        $via = isset(self::VIA[$x['via'] ?? '']) ? (string)$x['via'] : 'guardia';
        $st = $pdo->prepare("SELECT d.id, d.clave, d.codigo, d.nombre AS al_ligar, p.nombre FROM personal_documentos d LEFT JOIN personal p ON p.clave = d.clave WHERE d.huella = ? AND d.vigente = 1");
        $st->execute([$h]);
        $ya = $st->fetch(PDO::FETCH_ASSOC);
        if ($ya && (string)$ya['clave'] === (string)$pe['clave']) {
            if ((string)$ya['al_ligar'] !== (string)$pe['nombre']) $pdo->prepare("UPDATE personal_documentos SET nombre = ? WHERE id = ?")->execute([$pe['nombre'], (int)$ya['id']]);
            return ['res' => 'ok', 'codigo' => (string)$pe['codigo'], 'message' => 'Ese documento ya era de ' . $pe['nombre'] . ' (' . $carnet . ').'] + $r;
        }
        $esCodigo = !empty($x['cod']) || in_array($tipo, ['LICENCIA', 'OTRO'], true);
        if ($ya && self::esLaMisma((string)$ya['al_ligar'], $ya['nombre']) && !self::libre($pdo, (string)$ya['clave']) && !($via === 'guardia' && !empty($x['mover']) && !$esCodigo))
            return ['res' => 'otra', 'de' => (string)$ya['codigo'], 'pasar' => !$esCodigo, 'message' => 'Ese documento ya está ligado a ' . ($ya['nombre'] ?: 'otra persona') . ' (' . Planta::textoCarnet((string)$ya['codigo']) . ').'
                    . ($esCodigo ? ' Si fue un error, quítaselo primero en «Buscar persona»; si las dos licencias traen el mismo código, no sirve: que enseñe su INE.' : '')] + $r;
        $st = $pdo->prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT clave) AS de, COALESCE(SUM(clave = ? AND bloqueada = 1), 0) AS quitada FROM personal_documentos WHERE huella = ?");
        $st->execute([$pe['clave'], $h]);
        $antes = $st->fetch(PDO::FETCH_ASSOC);
        if ($via === 'nombre' && (int)$antes['quitada'])
            return ['res' => 'quitada', 'message' => 'A ' . $pe['nombre'] . ' se le quitó ese documento: el guardia tiene que decir si es suyo.'] + $r;
        if ($esCodigo && (int)$antes['n'] >= 2 && (int)$antes['de'] >= 2)
            return ['res' => 'error', 'message' => 'Ese código ya se ligó a personas distintas: no sirve para saber de quién es. Que enseñe su INE o su pasaporte.'] + $r;
        $st = $pdo->prepare("SELECT COUNT(*) FROM personal_documentos WHERE clave = ? AND vigente = 1");
        $st->execute([$pe['clave']]);
        if ((int)$st->fetchColumn() >= self::POR_PERSONA) return ['res' => 'error', 'message' => $pe['nombre'] . ' ya tiene ' . self::POR_PERSONA . ' documentos ligados: quita los que ya no usa.'] + $r;
        $ahora = self::ahoraTxt();
        try {
            $pdo->beginTransaction();
            $pdo->prepare("UPDATE personal_documentos SET bloqueada = 0 WHERE huella = ? AND clave = ?")->execute([$h, $pe['clave']]);
            if ($ya) $pdo->prepare("UPDATE personal_documentos SET vigente = NULL, quitado = ?, quitado_por = ? WHERE id = ?")->execute([$ahora, 'Pasó a ' . $carnet . ' · ' . self::quien($usr), (int)$ya['id']]);
            $pdo->prepare("INSERT INTO personal_documentos (huella, clave, codigo, tipo, via, creado, usuario, usuario_nombre, rol, nombre) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                ->execute([$h, $pe['clave'], $pe['codigo'], $tipo, $via, $ahora, mb_substr((string)($usr['usuario'] ?? ''), 0, 50), self::quien($usr), (string)($usr['rol'] ?? ''), mb_substr((string)$pe['nombre'], 0, 150)]);
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if (!($e instanceof \PDOException && $e->getCode() === '23000')) throw $e;
            return ['res' => 'otra', 'message' => 'Otra tableta acaba de ligar ese documento: vuelve a leerlo.'] + $r;      // (dos a la vez)
        }
        return ['res' => 'ok', 'nueva' => true, 'codigo' => (string)$pe['codigo'], 'message' => 'Listo: ' . $pe['nombre'] . ' (' . $carnet . ') ya entra con su ' . self::enFrase($tipo) . '.'] + $r;
    }
    private static function enFrase(string $t): string {
        return ['INE' => 'INE', 'PASAPORTE' => 'pasaporte', 'LICENCIA' => 'licencia', 'ID' => 'identificación'][$t] ?? 'documento';
    }

    /** DOCOF_BUSCAR {h}: de quién es un documento que esta tableta no conoce (se pudo ligar hace un momento en otra) */
    public static function buscar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($usr)) return ['status' => 'error', 'message' => 'Tu cuenta no consulta documentos.'];
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT d.clave, d.codigo, d.nombre AS al_ligar, p.nombre FROM personal_documentos d LEFT JOIN personal p ON p.clave = d.clave WHERE d.huella = ? AND d.vigente = 1");
        $st->execute([strtolower((string)($p['h'] ?? ''))]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if ($f && !self::esLaMisma((string)$f['al_ligar'], $f['nombre'])) $f = null;
        return ['status' => 'success', 'codigo' => $f ? (string)$f['codigo'] : '', 'libre' => $f ? self::libre($pdo, (string)$f['clave']) : false];
    }

    /** DOCOF_QUITAR {id}: ese documento ya no es de esa persona (se ligó por error, lo perdió). Queda en el historial y bloqueada: el
        sistema solo no se lo regresa por el nombre. */
    public static function quitar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($usr)) return ['status' => 'error', 'message' => 'Tu cuenta no quita documentos.'];
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT * FROM personal_documentos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'error', 'message' => 'Ese documento ya no está.'];
        if ($f['vigente'] === null) return ['status' => 'success', 'h' => (string)$f['huella'], 'message' => 'Ya se había quitado.'];
        $pdo->prepare("UPDATE personal_documentos SET vigente = NULL, bloqueada = 1, quitado = ?, quitado_por = ? WHERE id = ?")->execute([self::ahoraTxt(), self::quien($usr), (int)$f['id']]);
        return ['status' => 'success', 'h' => (string)$f['huella'], 'message' => 'Se quitó: ese documento ya no abre como ' . Planta::textoCarnet((string)$f['codigo']) . '.'];
    }

    /** Los documentos con los que entra una persona («Buscar persona»: ACCESOS_PERSONA) */
    public static function dePersona(PDO $pdo, string $clave): ?array {
        if (!self::disponible()) return null;
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT id, tipo, via, creado, usuario_nombre FROM personal_documentos WHERE clave = ? AND vigente = 1 ORDER BY id");
            $st->execute([$clave]);
            return array_map(fn($f) => ['id' => (int)$f['id'], 'tipo' => (string)$f['tipo'], 'nombre' => self::TIPOS[$f['tipo']] ?? 'Documento', 'via' => (string)$f['via'],
                                        'creado' => (string)$f['creado'], 'por' => (string)$f['usuario_nombre']], $st->fetchAll(PDO::FETCH_ASSOC));
        } catch (\Throwable $e) { error_log('[DocumentoOficial] dePersona: ' . $e->getMessage()); return []; }
    }

    /** La marca de la fecha de nacimiento (de la CURP registrada): AAMMDD con la sal y su ID, sólo 2 letras: una de cada 256 fechas da la
        misma, así distingue a dos personas que se llaman igual y no dice la fecha. La MISMA cuenta en accesos.html */
    public static function marcaNac(string $sal, string $clave, string $aammdd): string { return substr(hash('sha256', $sal . '|N:' . $clave . ':' . $aammdd), 0, 2); }

    /**
     * Para las tabletas (ACCESOS_ALERTAS_16H, con docof_v): la sal, las ligas vigentes {huella: ID sin ceros}, las que quitó el guardia
     * (no: {huella: [ID]}) y las marcas de nacimiento {ID: marca}, sólo si algo cambió.
     */
    public static function paraTelefono(PDO $pdo, string $tiene): array {
        self::asegurar($pdo);
        $ligas = []; $no = [];
        foreach ($pdo->query("SELECT d.huella, d.clave, d.vigente, d.bloqueada, d.nombre AS al_ligar, p.nombre FROM personal_documentos d LEFT JOIN personal p ON p.clave = d.clave
                               WHERE d.vigente = 1 OR d.bloqueada = 1 ORDER BY d.id")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            if ((int)$f['vigente'] === 1) { if (self::esLaMisma((string)$f['al_ligar'], $f['nombre'])) $ligas[$f['huella']] = (string)$f['clave']; }
            elseif (!in_array((string)$f['clave'], $no[$f['huella']] ?? [], true)) $no[$f['huella']][] = (string)$f['clave'];
        }
        $curps = [];
        if (Planta::documental()) {
            Documental::asegurar($pdo);
            foreach ($pdo->query("SELECT codigo, curp FROM doc_personas WHERE activo = 1 AND codigo <> '' AND curp <> ''")->fetchAll(PDO::FETCH_NUM) as [$c, $q])
                if (preg_match('/^[A-Z]{4}(\d{6})/', (string)$q, $m)) $curps[ControlAccesos::claveId((string)$c)] = $m[1];
        }
        $v = 'v2.' . count($ligas) . '.' . substr(md5((string)json_encode([$ligas, $no, $curps])), 0, 16);
        if ($tiene === $v) return ['docof_v' => $v, 'docof_sin_cambios' => true];
        $sal = self::sal($pdo);
        $nac = [];
        foreach ($curps as $c => $f) $nac[(string)$c] = self::marcaNac($sal, (string)$c, $f);
        return ['docof_v' => $v, 'docof' => ['sal' => $sal, 'ligas' => $ligas ?: new \stdClass(), 'no' => $no ?: new \stdClass(), 'nac' => $nac ?: new \stdClass()]];
    }

    /* ── Lo que pasa con la persona ── */
    /** Le cambiaron el ID: sus documentos van con ella (dentro de la transacción de Personal::moverDatosDeId) */
    public static function mover(PDO $pdo, string $antes, string $nueva, string $codigo): void {
        $pdo->prepare("UPDATE personal_documentos SET clave = ?, codigo = ? WHERE clave = ?")->execute([$nueva, $codigo, $antes]);
    }
    /** Salió de la base: sus documentos ya no abren */
    public static function alEliminar(PDO $pdo, string $clave, string $quien): void {
        $pdo->prepare("UPDATE personal_documentos SET vigente = NULL, quitado = ?, quitado_por = ? WHERE clave = ? AND vigente = 1")->execute([self::ahoraTxt(), mb_substr($quien, 0, 150), $clave]);
    }
}
