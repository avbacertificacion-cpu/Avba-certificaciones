<?php
/* ══════════════════════════════════════════════════════════════
   EL ÁREA DE PRUEBAS (cuidado 63)

   Pedido del usuario (29/12/2026): «Genérame un área de pruebas para que el cliente revise cómo se suben los documento y se validan».

   Es OTRA instalación de La Laguna, con su propia carpeta (public_html/pruebas/controlaccesos-laguna), su propia base de datos y todo inventado: ahí
   el cliente sube, se equivoca, aprueba y rechaza sin tocar la planta. El código es el mismo (copiar() lo trae de la planta cada vez que se publica).
   Este archivo está en las dos, pero en la planta de verdad NO HACE NADA: sólo despierta donde config.php dice AREA_PRUEBAS y la clave de la
   instalación es «laguna» (disponible()); y sólo vacía una base que tenga su propia señal (esMia()).

   config.php del área:  AREA_PRUEBAS true · AREA_ORIGEN la carpeta de la planta · AREA_LLAVE y AREA_LLAVE_AVBA, sha256 de la clave del enlace del
   cliente y del de AVBA · AREA_SECRETO al azar (de ahí salen las contraseñas de sus cuentas; nadie las escribe) · SIN_CORREO true.

   Además del enlace, se entra con el usuario y la contraseña que Administración AVBA manda por correo desde la planta (api/AreaAccesos.php).
   Quien prueba puede CREAR SU EMPRESA (empresaNueva): entra a su portal con «La empresa», agrega a su gente y sube lo que le toca (29/12/2026: «El cliente
   deberá poder crear una empresa y subir la documentación que le corresponda. Y de ahí comenzar toda la validación»).
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/AreaEjemplos.php';
require_once __DIR__ . '/AreaAccesos.php';

final class AreaPruebas {
    public const CLAVE = 'laguna';
    public const DIAS = 7;                       // a los cuántos días SIN USARSE, al abrirla, empieza de nuevo
    public const DIAS_TODO = 30;                 // y a los cuántos de armada, aunque se use: lo que alguien subió no se queda para siempre
    public const MAX_EMPRESAS = 40;
    /** Los papeles: con qué cuenta entra cada uno y a qué página llega. «admin», sólo con el enlace de AVBA */
    public const PAPELES = [
        'empresa' => ['usuario' => 'prueba.empresa', 'rol' => 'PROVEEDOR', 'nombre' => 'MONTAJES EJEMPLO DEL NAZAS', 'ir' => 'proveedor.html'],
        'avba'    => ['usuario' => 'prueba.avba',    'rol' => 'REVISOR',   'nombre' => 'REVISIÓN DE EJEMPLO',        'ir' => 'documental.html'],
        'medico'  => ['usuario' => 'prueba.medico',  'rol' => 'MEDICOQUANTUM', 'nombre' => 'SERVICIO MÉDICO DE EJEMPLO', 'ir' => 'documental.html'],      // (cuidado 67) valida los documentos médicos
        'planta'  => ['usuario' => 'prueba.planta',  'rol' => 'PLANTA',    'nombre' => 'CUENTA DE EJEMPLO',          'ir' => 'index.html'],
        'caseta'  => ['usuario' => 'prueba.caseta',  'rol' => 'ACCESOS',   'nombre' => 'CASETA DE EJEMPLO',          'ir' => 'accesos.html'],
        'admin'   => ['usuario' => 'prueba.admin',   'rol' => 'ADMIN',     'nombre' => 'ADMINISTRACIÓN AVBA',        'ir' => 'gemini.html'],
    ];
    private const SIEMBRA = '4';                 // al cambiar lo que se siembra o la lista de documentos, súbelo: la portada empieza de nuevo sola (se pierde lo que el cliente lleve: avísale)
    private const SENAL = 'area_pruebas';        // en ca_ajustes: esta base es de un área de pruebas (sin ella no se vacía nada)

    private PDO $pdo;
    private Auth $auth;
    public function __construct(PDO $pdo, Auth $auth) { $this->pdo = $pdo; $this->auth = $auth; }

    public static function disponible(): bool { return defined('AREA_PRUEBAS') && AREA_PRUEBAS === true && defined('AREA_SECRETO') && strlen((string)AREA_SECRETO) >= 32 && Planta::clave() === self::CLAVE; }
    /** '' (la clave no es) | 'cliente' | 'avba' */
    public static function quien(string $llave): string {
        $h = hash('sha256', trim($llave));
        if (trim($llave) === '') return '';
        if (defined('AREA_LLAVE_AVBA') && hash_equals((string)AREA_LLAVE_AVBA, $h)) return 'avba';
        return defined('AREA_LLAVE') && hash_equals((string)AREA_LLAVE, $h) ? 'cliente' : '';
    }
    private static function error(string $m): array { return ['status' => 'error', 'message' => $m]; }
    private static function clave(string $papel): string { return substr(hash_hmac('sha256', 'area|' . $papel, (string)AREA_SECRETO), 0, 32); }
    private function ajuste(string $k): string { $s = $this->pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?"); $s->execute([$k]); return (string)($s->fetchColumn() ?: ''); }
    private function poner(string $k, string $v): void {
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([$k, $v]);
    }
    /** ¿Esta base es del área? La señal la pone preparar() y sólo en una base que todavía no tiene empresas ni cuentas de nadie */
    private function esMia(): bool {
        Personal::asegurarTablas($this->pdo);
        new Documental($this->pdo);                                             // crea sus tablas si faltan
        if ($this->ajuste(self::SENAL) === '1') return true;
        $n = (int)$this->pdo->query("SELECT (SELECT COUNT(*) FROM usuarios) + (SELECT COUNT(*) FROM doc_empresas) + (SELECT COUNT(*) FROM personal)")->fetchColumn();
        if ($n > 0) return false;
        $this->poner(self::SENAL, '1');
        return true;
    }

    /* ── Lo que enseña la portada (area.html) ── */
    /** ¿Ya toca empezar de nuevo? Una semana sin que nadie entre, un mes de armada, o cambió lo que se siembra */
    private function vencida(string $creada): bool {
        $dias = fn(int $n): string => date('Y-m-d H:i:s', time() - $n * 86400);
        return $creada !== '' && (max($creada, $this->ajuste('area_uso')) < $dias(self::DIAS) || $creada < $dias(self::DIAS_TODO) || $this->ajuste('area_siembra') !== self::SIEMBRA);
    }
    /** $empresaId: con cuál se está probando (0 o una que ya no está: la de ejemplo) */
    public function estado(string $quien, int $empresaId = 0, string $nombre = ''): array {
        if (!$this->esMia()) return self::error('Esta base no es del área de pruebas.');
        $creada = $this->ajuste('area_creada');
        $r = ['status' => 'success', 'avba' => $quien === 'avba', 'nombre' => $nombre, 'preparada' => $creada !== '', 'vencida' => $this->vencida($creada), 'dias' => self::DIAS,
              'ia' => (new Gemini($this->pdo))->activo(), 'personas' => [], 'por_revisar' => 0, 'en_medico' => 0, 'empresa' => '', 'empresa_id' => 0, 'empresas' => []];
        if (!$r['preparada']) return $r;
        $doc = new Documental($this->pdo); $this->cuenta('medico');             // su cuenta existe aunque nadie haya entrado con ella: sin ninguna, AVBA ve el aviso de que falta
        $r['por_revisar'] = (int)$this->pdo->query("SELECT COUNT(*) FROM doc_documentos d JOIN doc_empresas e ON e.id = d.empresa_id WHERE d.estado = 'P' AND e.activo = 1")->fetchColumn();
        $r['en_medico'] = DocMedicos::comoVa($this->pdo)['esperan']; $r['por_revisar'] -= $r['en_medico'];
        $adm = $this->usuario('admin'); $mia = (int)$this->ajuste('area_empresa');
        foreach ($doc->empresas($adm)['empresas'] ?? [] as $x) if ($x['activo']) {
            $z = $x['resumen'];
            $r['empresas'][] = ['id' => (int)$x['id'], 'nombre' => $x['nombre'], 'ejemplo' => (int)$x['id'] === $mia, 'creada' => (string)$x['creado_por'] === self::DE_LA_PRUEBA || $x['contrato'] !== '', 'contrato' => (string)$x['contrato'], 'documentos' => [(int)$z['documentos']['cumple'], (int)$z['documentos']['total']],
                                'personas' => (int)$z['personas'], 'entran' => (int)$z['entran'], 'por_revisar' => (int)$z['por_revisar'] + (int)$z['en_medico']];
        }
        // Las que creó quien prueba, primero; después la de ejemplo
        usort($r['empresas'], fn($x, $y) => [$y['creada'], $y['ejemplo'], $y['id']] <=> [$x['creada'], $x['ejemplo'], $x['id']]);
        $id = in_array($empresaId, array_column($r['empresas'], 'id'), true) ? $empresaId : $mia;
        $e = $doc->empresa(['id' => $id], $adm);
        if (($e['status'] ?? '') === 'success') {
            $r['empresa'] = $e['empresa']['nombre']; $r['empresa_id'] = $id;
            foreach ($e['personas'] as $p) if ($p['activo']) $r['personas'][] = ['nombre' => $p['nombre'], 'puesto' => $p['puesto'], 'entra' => $p['acceso']['entra'], 'motivos' => $p['acceso']['motivos']];
        }
        return $r;
    }

    /* ── «Crear mi empresa»: la misma alta que hace Administración o la planta (Documental::empresaGuardar) ── */
    public const DE_LA_PRUEBA = 'QUIEN PRUEBA';
    public function empresaNueva(string $nombre, string $rfc): array {
        if (!$this->esMia() || $this->ajuste('area_creada') === '') return self::error('El área de pruebas todavía se está preparando: espera un momento.');
        if ((int)$this->pdo->query("SELECT COUNT(*) FROM doc_empresas WHERE activo = 1")->fetchColumn() >= self::MAX_EMPRESAS) return self::error('Ya hay muchas empresas en la prueba: usa una de las que están o toca «Empezar de nuevo».');
        $alta = fn(array $x) => (new Documental($this->pdo))->empresaGuardar(['nombre' => $nombre, 'rfc' => $rfc, 'contacto' => '', 'correos' => ''] + $x, ['nombre' => self::DE_LA_PRUEBA] + $this->usuario('admin'), $this->auth);
        $r = $alta([]); if (($r['codigo'] ?? '') === 'YA_INACTIVA') $r = $alta(['otra' => 1]);      // en la prueba, la desactivada se queda como está
        if (($r['status'] ?? '') !== 'success') return $r;
        $this->poner('area_uso', date('Y-m-d H:i:s'));
        return ['status' => 'success', 'empresa_id' => (int)$r['id'], 'message' => $r['message']];
    }
    /** ¿Esa empresa está en el área y activa? Su id; si no, la de ejemplo */
    private function cual(int $empresaId): int {
        if ($empresaId > 0) { $st = $this->pdo->prepare("SELECT id FROM doc_empresas WHERE id = ? AND activo = 1"); $st->execute([$empresaId]); if ($id = (int)$st->fetchColumn()) return $id; }
        return (int)$this->ajuste('area_empresa');
    }

    /* ── Entrar con un papel: su sesión, como si hubiera escrito su usuario y su contraseña ── */
    public function entrar(string $papel, string $quien, int $empresaId = 0): array {
        $x = self::PAPELES[$papel] ?? null;
        if (!$x || ($papel === 'admin' && $quien !== 'avba')) return self::error('Ese papel no está en el área de pruebas.');
        if (!$this->esMia() || $this->ajuste('area_creada') === '') return self::error('El área de pruebas todavía se está preparando: espera un momento.');
        $id = 0; $llave = $papel;
        if ($papel === 'empresa' && ($id = $this->cual($empresaId)) !== (int)$this->ajuste('area_empresa')) { [$x, $llave] = $this->cuentaEmpresa($id); }
        else $this->cuenta($papel);
        $this->poner('area_uso', date('Y-m-d H:i:s'));
        $r = $this->auth->login(['usuario' => $x['usuario'], 'password' => self::clave($llave), 'dispositivo_desc' => 'Área de pruebas']);
        return ($r['status'] ?? '') === 'success' ? $r + ['papel' => $papel, 'ir' => $x['ir']] + ($id ? ['empresa_id' => $id] : []) : $r;
    }
    /** Su cuenta, activa y con su contraseña (alguien pudo desactivarla o cambiarla mientras probaba). Regresa su id */
    private function cuenta(string $papel): int { return $this->cuentaCon(self::PAPELES[$papel], $papel); }
    /** La cuenta de una empresa que creó quien prueba: [cómo es, de qué sale su contraseña] */
    private function cuentaEmpresa(int $id): array {
        $st = $this->pdo->prepare("SELECT nombre FROM doc_empresas WHERE id = ?"); $st->execute([$id]);
        $x = ['usuario' => 'prueba.e' . $id, 'nombre' => mb_substr((string)$st->fetchColumn(), 0, 150)] + self::PAPELES['empresa'];
        $u = $this->cuentaCon($x, 'e' . $id);
        $st = $this->pdo->prepare("SELECT empresa_id FROM doc_cuentas WHERE usuario_id = ?"); $st->execute([$u]);
        if ((int)$st->fetchColumn() !== $id) {
            $this->pdo->prepare("DELETE FROM doc_cuentas WHERE usuario_id = ?")->execute([$u]);
            $this->pdo->prepare("INSERT INTO doc_cuentas (usuario_id, empresa_id, creado, creado_por) VALUES (?, ?, NOW(), ?)")->execute([$u, $id, self::DE_LA_PRUEBA]);
        }
        return [$x, 'e' . $id];
    }
    private function cuentaCon(array $x, string $llave): int {
        $st = $this->pdo->prepare("SELECT id, password_hash, rol, nombre, activo FROM usuarios WHERE usuario = ?"); $st->execute([$x['usuario']]);
        $u = $st->fetch(PDO::FETCH_ASSOC);
        if (!$u) {
            $this->pdo->prepare("INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES (?, ?, ?, ?, 1)")->execute([$x['usuario'], password_hash(self::clave($llave), PASSWORD_DEFAULT), $x['rol'], $x['nombre']]);
            return (int)$this->pdo->lastInsertId();
        }
        if ($u['rol'] !== $x['rol'] || $u['nombre'] !== $x['nombre'] || !(int)$u['activo'] || !password_verify(self::clave($llave), (string)$u['password_hash']))
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ?, rol = ?, nombre = ?, activo = 1 WHERE id = ?")->execute([password_hash(self::clave($llave), PASSWORD_DEFAULT), $x['rol'], $x['nombre'], (int)$u['id']]);
        $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$x['usuario']]);
        return (int)$u['id'];
    }
    private function usuario(string $papel): array { $x = self::PAPELES[$papel]; return ['id' => $this->cuenta($papel), 'usuario' => $x['usuario'], 'rol' => $x['rol'], 'nombre' => $x['nombre']]; }

    /* ── El documento de ejemplo para la ventana de subir ── */
    public function ejemplo(int $tipoId, int $personaId, string $caso, int $empresaId = 0): array {
        if (!$this->esMia()) return self::error('Esta base no es del área de pruebas.');
        Documental::asegurar($this->pdo);
        $st = $this->pdo->prepare("SELECT t.*, q.quien FROM doc_tipos t LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id WHERE t.id = ?"); $st->execute([$tipoId]); $t = $st->fetch(PDO::FETCH_ASSOC);
        if (!$t) return self::error('Ese documento ya no está en la lista.');
        $p = null; $eid = $this->cual($empresaId);
        if ($personaId > 0) {
            $st = $this->pdo->prepare("SELECT p.*, " . Extranjeros::COLUMNA . " FROM doc_personas p " . Extranjeros::UNE . " WHERE p.id = ?"); $st->execute([$personaId]); $p = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$p) return self::error('Esa persona ya no está.');
            $eid = (int)$p['empresa_id'];
        }
        $st = $this->pdo->prepare("SELECT nombre, rfc FROM doc_empresas WHERE id = ?"); $st->execute([$eid]); $e = $st->fetch(PDO::FETCH_ASSOC);
        if (!$e) return self::error('Esa empresa ya no está.');
        $t['lista'] = ListaPersonal::modos($this->pdo)[$tipoId] ?? ''; $g = $p ? [] : Extranjeros::aQuienBuscar(Extranjeros::quien($t), $this->gente($eid));      // en el SUA no vienen los extranjeros; en la carta, sí (cuidado 74)
        // El SUA y la carta de ejemplo se arman con la gente registrada en ese momento: a quien se agregue después no la traen
        if ($t['lista'] === 'S' && !$g) return self::error('Primero registra a tu personal, en «Personal»: este documento de ejemplo trae los nombres de tu gente.');
        if ($caso === 'falta' && count($g) < 2) return self::error('Para este ejemplo registra al menos a dos personas: el documento trae a todas menos a una.');
        $r = AreaEjemplos::hacer($t, $e, $p, $caso, date('Y-m-d', ControlAccesos::ahora()), $g);
        $r['hojas'] = array_map(fn($h) => ['nombre' => $h[0], 'jpg' => base64_encode($h[1])], $r['hojas']);
        return ['status' => 'success'] + $r;
    }

    /** El QR de cada persona, para la cámara de prueba de la caseta (js/area-pruebas.js): el mismo que descarga su empresa */
    public function qr(int $empresaId = 0): array {
        if (!$this->esMia()) return self::error('Esta base no es del área de pruebas.');
        $st = $this->pdo->prepare("SELECT p.nombre, p.puesto, p.codigo, e.nombre AS empresa FROM doc_personas p JOIN doc_empresas e ON e.id = p.empresa_id WHERE p.activo = 1 AND e.activo = 1 AND p.codigo <> '' ORDER BY e.id = ? DESC, e.id, p.id LIMIT 24"); $st->execute([$this->cual($empresaId)]); $l = $st->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'success', 'personas' => array_map(fn($x) => ['nombre' => $x['nombre'], 'puesto' => $x['puesto'], 'empresa' => $x['empresa'], 'qr' => Personal::caminoQr(Documental::carnetDe((string)$x['codigo']))], $l)];
    }

    /** El personal activo de una empresa, para los documentos que traen su lista */
    private function gente(int $empresaId): array {
        $st = $this->pdo->prepare("SELECT p.nombre, p.nss, p.curp, " . Extranjeros::COLUMNA . " FROM doc_personas p " . Extranjeros::UNE . " WHERE p.empresa_id = ? AND p.activo = 1 ORDER BY p.id"); $st->execute([$empresaId]);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    }

    /* ── Empezar de nuevo: se vacía TODO y se vuelve a sembrar ── */
    public function empezar(): array {
        @set_time_limit(180); @ignore_user_abort(true);
        if (!$this->esMia()) return self::error('Esta base no es del área de pruebas: no se tocó nada.');
        $c = $this->pdo->query("SELECT GET_LOCK(CONCAT(DATABASE(), '.area'), 0)")->fetchColumn();
        if ((int)$c !== 1) return ['status' => 'success', 'en_proceso' => true, 'message' => 'Ya se está preparando.'];
        try {
            $this->pdo->prepare("DELETE FROM ca_ajustes WHERE clave = 'area_creada'")->execute();
            $this->vaciar();
            $this->sembrar();
            $this->poner('area_siembra', self::SIEMBRA);
            $this->poner('area_creada', date('Y-m-d H:i:s'));
        } finally { $this->pdo->query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), '.area'))"); }
        return ['status' => 'success', 'message' => 'El área de pruebas quedó como al principio.'];
    }
    private function vaciar(): void {
        // Se quedan las cuentas del área con sus sesiones (quien está dentro sigue dentro) y la conexión con la inteligencia artificial
        // …y a quién se le mandó el acceso (AreaAccesos)
        $deja = array_merge(['usuarios', 'sesiones_usuario', 'ca_llaves_envio', 'ca_ajustes', 'ia_lecturas'], AreaAccesos::TABLAS);      // lo gastado en leer no se borra: se cobró (cuidado 69)
        // Lo que Gemini ya leyó se sigue contando: se cobró, y «Empezar de nuevo» no regresa el tope del día (Gemini::previas)
        try {
            $st = $this->pdo->prepare("SELECT COALESCE(SUM(IF(cuando >= ?, GREATEST(intentos, 1), 0)), 0), COALESCE(SUM(IF(cuando >= ?, GREATEST(intentos, 1), 0)), 0) FROM doc_analisis");
            $hoy = date('Y-m-d', ControlAccesos::ahora()); $st->execute([$hoy . ' 00:00:00', substr($hoy, 0, 7) . '-01 00:00:00']); $n = $st->fetch(PDO::FETCH_NUM);
            if ($n && (int)$n[1] > 0) (new Gemini($this->pdo))->recordar((int)$n[0], (int)$n[1]);
        } catch (\PDOException $e) {}                                 // la primera vez todavía no está la tabla
        $this->pdo->exec("SET FOREIGN_KEY_CHECKS = 0");
        foreach ($this->pdo->query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'")->fetchAll(PDO::FETCH_COLUMN) as $t)
            if (!in_array($t, $deja, true) && preg_match('/^[A-Za-z0-9_]+$/', $t)) $this->pdo->exec("DELETE FROM `$t`");
        $this->pdo->exec("SET FOREIGN_KEY_CHECKS = 1");
        $q = implode(',', array_fill(0, count(self::PAPELES), '?'));
        $this->pdo->prepare("DELETE FROM usuarios WHERE usuario NOT IN ($q)")->execute(array_column(self::PAPELES, 'usuario'));
        $this->pdo->exec("DELETE FROM sesiones_usuario WHERE usuario_id NOT IN (SELECT id FROM usuarios)");
        $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave NOT LIKE 'ia\\_%' AND clave <> '" . self::SENAL . "'");
        self::borrarArchivos(ControlAccesos::carpeta());
    }
    /** Los archivos que se subieron (la carpeta y sus .htaccess se quedan) */
    private static function borrarArchivos(string $dir): void {
        $dir = rtrim($dir, '/');
        if (!is_dir($dir) || is_link($dir)) return;
        foreach (scandir($dir) ?: [] as $f) {
            if ($f === '.' || $f === '..' || $f === '.htaccess') continue;
            if (is_dir("$dir/$f") && !is_link("$dir/$f")) { self::borrarArchivos("$dir/$f"); @rmdir("$dir/$f"); } else @unlink("$dir/$f");
        }
    }

    /**
     * Dos empresas inventadas, a medias, para que haya algo que hacer en cada papel:
     *   Montajes Ejemplo del Nazas (la del papel «La empresa»): su SUA, su REPSE y su carta responsiva, aprobados. RAMIRO ya puede entrar; a LUCÍA le falta su DC-3
     *   (súbelo y apruébalo: entra); el certificado de OMAR espera al servicio médico (valídalo: entra); BRENDA, la paramédica, acaba de llegar, sin nada (se le pide su CV).
     *   Andamios Ejemplo de la Comarca: en la fila de AVBA, un SUA correcto y una INE que es de otra persona; en la del servicio médico, un certificado que no se lee.
     */
    private function sembrar(): void {
        $doc = new Documental($this->pdo); $adm = $this->usuario('admin'); $rev = $this->usuario('avba'); $med = $this->usuario('medico');
        foreach (['planta', 'caseta', 'empresa'] as $x) $this->cuenta($x);
        $bien = function (array $r): array { if (($r['status'] ?? '') !== 'success') throw new \RuntimeException('[area] ' . ($r['message'] ?? 'no se pudo sembrar')); return $r; };
        $bien($doc->tiposTipicos($adm));
        $T = []; $mo = ListaPersonal::modos($this->pdo);
        foreach ($this->pdo->query("SELECT * FROM doc_tipos WHERE activo = 1 ORDER BY orden")->fetchAll(PDO::FETCH_ASSOC) as $t) $T[$t['nombre']] = $t + ['lista' => $mo[(int)$t['id']] ?? ''];
        $hoy = date('Y-m-d', ControlAccesos::ahora()); $tmp = tempnam(sys_get_temp_dir(), 'area');
        /** Sube un documento de ejemplo y lo deja: '' en revisión | aprobar | observar | rechazar */
        $pon = function (string $tipo, array $e, ?array $p, string $caso, string $accion, string $motivo = '', int $hace = 3) use ($doc, $adm, $rev, $med, $bien, &$T, $hoy, $tmp) {
            $t = $T[$tipo]; $g = $p ? [] : $this->gente((int)$e['id']); $x = AreaEjemplos::hacer($t, $e, $p, $caso, $hoy, $g);
            if ($t['vigencia'] === 'D' && $hace !== 3) { $h2 = date('Y-m-d', strtotime($hoy . ' 12:00:00 -' . ($hace - 3) . ' days')); $x = AreaEjemplos::hacer($t, $e, $p, $caso, $h2, $g); }
            $uid = 'area-' . bin2hex(random_bytes(12));
            $bien($doc->subir(['uid' => $uid, 'empresa_id' => (int)$e['id'], 'persona_id' => $p ? (int)$p['id'] : 0, 'tipo_id' => (int)$t['id'], 'fecha' => $x['fecha'], 'vence' => $x['vence'], 'archivos' => count($x['hojas'])], $adm));
            foreach ($x['hojas'] as $i => [$nom, $jpg]) { file_put_contents($tmp, $jpg); $bien($doc->archivo(['uid' => $uid, 'n' => $i + 1], ['tmp_name' => $tmp, 'size' => strlen($jpg), 'error' => 0, 'name' => $nom], $adm)); }
            // Lo subió la empresa (no Administración): así se ve en su historial
            $this->pdo->prepare("UPDATE doc_documentos SET usuario = ?, usuario_nombre = ?, rol = 'PROVEEDOR' WHERE uid = ?")->execute([self::PAPELES['empresa']['usuario'], mb_substr((string)$e['nombre'], 0, 150), $uid]);
            if ($accion === '') return;
            $st = $this->pdo->prepare("SELECT id FROM doc_documentos WHERE uid = ?"); $st->execute([$uid]);
            $bien($doc->revisar(['id' => (int)$st->fetchColumn(), 'accion' => $accion, 'motivo' => $motivo], DocMedicos::esTipo($t) ? $med : $rev));
        };
        $empresa = function (string $nombre, string $rfc, string $contacto) use ($doc, $adm, $bien): array {
            $r = $bien($doc->empresaGuardar(['nombre' => $nombre, 'rfc' => $rfc, 'contacto' => $contacto, 'correos' => ''], $adm, $this->auth));
            return ['id' => (int)$r['id'], 'nombre' => mb_strtoupper($nombre), 'rfc' => $rfc];
        };
        $persona = function (array $e, string $nombre, string $curp, string $nss, string $puesto, array $act) use ($doc, $adm, $bien): array {
            $r = $bien($doc->personaGuardar(['empresa_id' => $e['id'], 'nombre' => $nombre, 'curp' => AreaEjemplos::curp($curp), 'nss' => AreaEjemplos::nss($nss), 'puesto' => $puesto, 'actividades' => $act], $adm));
            return ['id' => (int)$r['persona']['id'], 'nombre' => $r['persona']['nombre'], 'curp' => AreaEjemplos::curp($curp), 'nss' => AreaEjemplos::nss($nss), 'puesto' => $puesto];
        };
        try {
            $A = $empresa('Montajes Ejemplo del Nazas, S.A. de C.V.', 'MEN200115A81', 'Contacto de ejemplo');
            $this->poner('area_empresa', (string)$A['id']);
            $this->pdo->prepare("DELETE FROM doc_cuentas WHERE usuario_id = ?")->execute([$this->cuenta('empresa')]);
            $this->pdo->prepare("INSERT INTO doc_cuentas (usuario_id, empresa_id, creado, creado_por) VALUES (?, ?, NOW(), ?)")->execute([$this->cuenta('empresa'), $A['id'], $adm['nombre']]);
            $ramiro = $persona($A, 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'VIDR850916HDGLRM0', '3108851190', 'SOLDADOR', []);
            $lucia = $persona($A, 'LUCÍA FERNANDA OCHOA MIRELES', 'OOML910722MDGCRC0', '3109915520', 'SUPERVISORA DE OBRA', []);
            $omar = $persona($A, 'OMAR ALEJANDRO SIFUENTES CARRANZA', 'SICO870403HCLFRM0', '3105870431', 'ELECTRICISTA', []);
            $persona($A, 'BRENDA YAMILETH OLVERA TREVIÑO', 'OETB960211MDGLRR0', '3112960218', 'PARAMÉDICA', []);
            // Los de la empresa, con su personal ya registrado (vienen sus nombres). El SUA, por vencer: el aviso en amarillo
            foreach (['SUA', 'REPSE', 'Carta responsiva'] as $n) $pon($n, $A, null, 'bien', 'aprobar', '', $n === 'SUA' ? 38 : 3);
            foreach (['INE', 'Certificado médico', 'Antidoping', 'DC-3'] as $n) {
                $pon($n, $A, $ramiro, 'bien', 'aprobar');
                if ($n !== 'DC-3') $pon($n, $A, $lucia, 'bien', 'aprobar');
                if ($n !== 'Certificado médico') $pon($n, $A, $omar, 'bien', 'aprobar');
            }
            $pon('Certificado médico', $A, $omar, 'bien', '');

            $B = $empresa('Andamios Ejemplo de la Comarca, S.A. de C.V.', 'AEC190508BT6', 'Contacto de ejemplo');
            $hector = $persona($B, 'HÉCTOR IVÁN BARRIENTOS QUIÑONES', 'BAQH830627HDGRXC0', '3103830622', 'ANDAMIERO', []);
            $pon('REPSE', $B, null, 'bien', 'aprobar');
            $pon('Carta responsiva', $B, null, 'otra', 'rechazar', 'La carta es de otra empresa.');
            $pon('SUA', $B, null, 'bien', '');
            $pon('INE', $B, $hector, 'otra', '');
            $pon('Certificado médico', $B, $hector, 'borroso', '');
            // Lo ya revisado, de hace dos días; lo que espera, de hace un rato: así «hoy revisaste…» cuenta sólo lo que haga quien prueba
            $f = fn(int $s) => date('Y-m-d H:i:s', ControlAccesos::ahora() - $s);
            $this->pdo->prepare("UPDATE doc_documentos SET subido = ?, completo = ?, revisado = ? WHERE revisado IS NOT NULL")->execute([$f(2 * 86400 + 5400), $f(2 * 86400 + 5400), $f(2 * 86400)]);
            $this->pdo->prepare("UPDATE doc_documentos SET subido = ?, completo = ? WHERE estado = 'P'")->execute([$f(2400), $f(2400)]);
            $this->pdo->prepare("UPDATE doc_personas SET creado = ?")->execute([$f(3 * 86400)]);      // antes de aprobar su SUA: a quien se registra después falta buscarla (cuidado 64)
        } finally { @unlink($tmp); }
    }

    /* ── El código: el mismo de la planta ─────────────────────────────────────────────────────────────── */
    /**
     * Copia la planta ($de) al área ($a) y le cambia sólo lo que la hace otra: su clave (así el navegador guarda lo suyo aparte: js/planta.js), sus letras
     * (PRU-0001: un QR del área no abre ninguna caseta de verdad), la franja de arriba (js/area-pruebas.js) y que los buscadores no la enseñen.
     * NUNCA toca su config/config.php ni sus uploads/. Las librerías (vendor) se usan las de la planta. Regresa cuántos archivos cambiaron.
     */
    private static function discreto(string $t): string { return str_replace(['Inteligencia artificial', 'inteligencia artificial', 'Gemini', 'gemini'], ['Lectura automática', 'lectura automática', 'la lectura automática', 'lectura'], $t); }
    public static function copiar(string $de, string $a): int {
        $de = rtrim($de, '/'); $a = rtrim($a, '/');
        if (basename($a) !== 'controlaccesos-' . self::CLAVE || realpath($de) === realpath($a) || !is_file("$de/js/planta.js") || !is_file("$de/api/plantas/lal.json")) throw new \RuntimeException('El área se arma de la carpeta de La Laguna en controlaccesos-' . self::CLAVE . '.');
        $n = 0;
        $pon = function (string $f, string $t) use ($a, &$n): void {
            $d = "$a/$f"; if (is_file($d) && filesize($d) === strlen($t) && md5_file($d) === md5($t)) return;
            if (!is_dir(dirname($d)) && !@mkdir(dirname($d), 0755, true) && !is_dir(dirname($d))) throw new \RuntimeException("No se pudo crear la carpeta de $f");
            $tmp = "$d.nuevo" . getmypid(); if (@file_put_contents($tmp, $t) !== strlen($t) || !@rename($tmp, $d)) { @unlink($tmp); throw new \RuntimeException("No se pudo guardar $f"); }
            if (substr($f, -4) === '.php' && function_exists('opcache_invalidate')) @opcache_invalidate($d, true);      // PHP guarda 2 segundos el archivo de antes: se mezclarían los dos
            $n++;
        };
        $cambia = function (string $t, string $busca, string $pone, string $donde): string { if (substr_count($t, $busca) !== 1) throw new \RuntimeException("Cambió $donde: hay que ajustar AreaPruebas::copiar"); return str_replace($busca, $pone, $t); };
        // Lo que cambia, antes que nada: si algo no cuadra, no se copia ni un archivo
        $planta = $cambia((string)file_get_contents("$de/js/planta.js"), "clave: 'lal', nombre: 'LAL', carpeta: 'controlaccesos-lal'", "clave: '" . self::CLAVE . "', nombre: 'PRUEBAS', carpeta: 'controlaccesos-" . self::CLAVE . "'", 'la tabla de js/planta.js')
                . "\n" . (string)file_get_contents("$de/js/area-pruebas.js");
        $r = json_decode((string)file_get_contents("$de/api/plantas/lal.json"), true);
        if (!is_array($r) || ($r['tarjeta']['qr']['carnet']['prefijo'] ?? '') !== 'LAL') throw new \RuntimeException('Cambió el carnet de lal.json: hay que ajustar AreaPruebas::copiar');
        $r = json_decode(str_replace(['(?:LAL[', '"VLAL"'], ['(?:PRU[', '"VPRU"'], json_encode($r, JSON_UNESCAPED_UNICODE)), true);
        $r['nombre'] = 'PRUEBAS'; $r['lugar'] = 'área de pruebas'; $r['tarjeta']['qr']['carnet']['prefijo'] = 'PRU';
        $hta = (string)file_get_contents("$de/.htaccess") . "\n# El área de pruebas no sale en los buscadores\n<IfModule mod_headers.c>\n  Header always set X-Robots-Tag \"noindex, nofollow\"\n</IfModule>\n";
        $propios = ['js/planta.js' => $planta, 'api/plantas/' . self::CLAVE . '.json' => json_encode($r, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), '.htaccess' => $hta,
                    'vendor/autoload.php' => "<?php\n// Las librerías son las de la planta (AreaPruebas::copiar)\nreturn require " . var_export("$de/vendor/autoload.php", true) . ";\n"];
        // El área la ve el cliente: no nombra a quien hace la lectura automática (lo decidió el usuario, 29/12/2026: eso y sus alcances se tratan con el cliente en el acuerdo de confidencialidad).
        // La clave y el modelo se manejan desde la planta (prueba.html, gemini.html): esas dos páginas no se copian y las que ya estaban se quitan
        $sin = ['gemini.html', 'prueba.html'];
        $fuera = '#^(config/(?!\.htaccess$)|uploads/(?!(accesos/)?\.htaccess$)|vendor/|descargas/|tests/|docs/|sql/|publicado\.json$|instalar\.php$|area-version\.json$)#';
        $it = new \RecursiveIteratorIterator(new \RecursiveCallbackFilterIterator(new \RecursiveDirectoryIterator($de, \FilesystemIterator::SKIP_DOTS),
            fn($f) => !preg_match($fuera, substr($f->getPathname(), strlen($de) + 1) . ($f->isDir() ? '/' : '')) || in_array(substr($f->getPathname(), strlen($de) + 1), ['config', 'uploads', 'uploads/accesos'], true)));
        foreach ($it as $f) { $rel = substr($f->getPathname(), strlen($de) + 1); if (!$f->isFile() || isset($propios[$rel]) || in_array($rel, $sin, true)) continue; $t = (string)file_get_contents($f->getPathname()); $pon($rel, preg_match('/\.(html|js|css)$/', $rel) ? self::discreto($t) : $t); }
        foreach ($propios as $f => $t) $pon($f, $t);
        foreach ($sin as $f) if (is_file("$a/$f")) @unlink("$a/$f");
        return $n;
    }
    /** ¿Se publicó algo nuevo en la planta? Se trae. true si cambió algo (la página se vuelve a abrir). Nunca detiene a quien está probando */
    public static function alDia(): bool {
        try {
            if (!defined('AREA_ORIGEN') || !is_file(AREA_ORIGEN . '/publicado.json')) return false;
            $a = dirname(__DIR__); $de = (string)AREA_ORIGEN;
            $p = json_decode((string)@file_get_contents("$de/publicado.json"), true); $v = (string)($p['huella'] ?? '');
            if ($v === '' || $v === 'en camino') return false;                        // a media publicación: la siguiente vez
            $ya = json_decode((string)@file_get_contents("$a/area-version.json"), true);
            // Con qué copiar() se armó: si esta versión trae otro, lo copió el de antes, con sus reglas, y hay que pasar otra vez (29/12/2026: los textos cambiados no salían)
            $con = (string)md5_file(__FILE__);
            if (($ya['huella'] ?? '') === $v && ($ya['con'] ?? '') === $con) return false;
            $c = @fopen(sys_get_temp_dir() . '/area-' . md5($a) . '.candado', 'c'); if (!$c || !flock($c, LOCK_EX | LOCK_NB)) return false;
            // Primero las reglas con las que se copia: con las de antes, un cambio que no esperaban la dejaba para siempre en la versión vieja (30/12/2026). La página se vuelve a abrir sola y la vuelta siguiente ya usa éstas
            $reglas = false;
            foreach (['api/AreaPruebas.php', 'api/AreaEjemplos.php', 'api/AreaAccesos.php'] as $f) {
                $t = (string)@file_get_contents("$de/$f"); if ($t === '' || md5($t) === @md5_file("$a/$f")) continue;
                $tmp = "$a/$f.nuevo" . getmypid(); if (@file_put_contents($tmp, $t) !== strlen($t) || !@rename($tmp, "$a/$f")) { @unlink($tmp); throw new \RuntimeException("No se pudo guardar $f"); }
                if (function_exists('opcache_invalidate')) @opcache_invalidate("$a/$f", true);
                $reglas = true;
            }
            if ($reglas) return true;
            $n = self::copiar($de, $a);
            $p = json_decode((string)@file_get_contents("$de/publicado.json"), true);
            if (($p['huella'] ?? '') !== $v) return $n > 0;                            // se publicó otra mientras se copiaba: la siguiente vez se completa
            file_put_contents("$a/area-version.json", json_encode(['huella' => $v, 'con' => $con, 'cuando' => date('c')]));
            return $n > 0;
        } catch (\Throwable $e) { error_log('[area] ' . $e->getMessage()); return false; }
    }
}
