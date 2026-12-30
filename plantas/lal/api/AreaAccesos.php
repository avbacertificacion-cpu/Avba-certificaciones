<?php
/* ══════════════════════════════════════════════════════════════
   EL ACCESO A LA PRUEBA, con usuario y contraseña (cuidado 63)

   Pedido del usuario (29/12/2026): «desde administrador debe existir la opción de ingresar un correo para enviarle el usuario y la contraseña de la prueba».

   Administración AVBA lo hace EN LA PLANTA DE VERDAD (prueba.html): es la que tiene correo; del área no sale ninguno. La cuenta, en cambio, vive en la base
   DEL ÁREA (area_accesos), que se abre con los datos de su config.php leídos sin ejecutarlo: la planta sólo toca ahí estas tablas y, si Administración lo
   enciende, la conexión con Gemini. Quien la recibe escribe su usuario y su contraseña en la portada del área y se le da una llave que vale lo mismo que el
   enlace del cliente (area_sesiones). «Empezar de nuevo» no quita los accesos (AreaPruebas::vaciar).

     quien() y entrar()   en el área: ¿de quién es esta llave? y cambiar usuario y contraseña por una
     accion()             en la planta, sólo ADMIN: AREA_ACCESOS, AREA_INVITAR, AREA_REENVIAR, AREA_QUITAR, AREA_ABRIR, AREA_IA
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/AreaPruebas.php';

final class AreaAccesos {
    public const ACCIONES = ['AREA_ACCESOS', 'AREA_INVITAR', 'AREA_REENVIAR', 'AREA_QUITAR', 'AREA_ABRIR', 'AREA_IA'];
    public const SOLO_POST = ['AREA_INVITAR', 'AREA_REENVIAR', 'AREA_QUITAR', 'AREA_ABRIR', 'AREA_IA'];
    public const TABLAS = ['area_accesos', 'area_sesiones', 'area_intentos'];      // las que «Empezar de nuevo» no vacía
    private const DIAS_SESION = 30;             // en el equipo de quien entró
    private const HORAS_PASE = 12;              // «Abrir el área», para Administración
    private const POR_HORA = 30;                // correos por cuenta por hora
    private const FALLOS = 8;                   // contraseñas equivocadas del mismo usuario en 15 minutos (y 40 desde la misma conexión)
    private const TOPE_MES_IA = 100;            // y pesos al mes, a lo más (cuidado 69)
    private const TOPE_IA = 100;                // documentos por día que lee Gemini en el área: los paga la misma cuenta de Google

    /** Sus tablas, en la base del área (nacen completas: el hosting no deja ALTER) */
    public static function asegurar(PDO $a): void {
        static $hecho = []; $k = spl_object_id($a); if (isset($hecho[$k])) return;
        $a->exec("CREATE TABLE IF NOT EXISTS area_accesos (
            id INT AUTO_INCREMENT PRIMARY KEY, usuario VARCHAR(50) NOT NULL, password_hash VARCHAR(255) NOT NULL, nombre VARCHAR(200) NOT NULL DEFAULT '', correo VARCHAR(190) NOT NULL DEFAULT '',
            activo TINYINT(1) NOT NULL DEFAULT 1, creado DATETIME NOT NULL, creado_por VARCHAR(150) NOT NULL DEFAULT '', enviado DATETIME NULL, envio VARCHAR(10) NOT NULL DEFAULT '',
            envio_error VARCHAR(300) NOT NULL DEFAULT '', entro DATETIME NULL, UNIQUE KEY uk_usuario (usuario)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $a->exec("CREATE TABLE IF NOT EXISTS area_sesiones (
            hash CHAR(64) NOT NULL PRIMARY KEY, acceso_id INT NOT NULL DEFAULT 0, quien VARCHAR(10) NOT NULL, creado DATETIME NOT NULL, vence DATETIME NOT NULL, KEY idx_acceso (acceso_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $a->exec("CREATE TABLE IF NOT EXISTS area_intentos (
            id INT AUTO_INCREMENT PRIMARY KEY, clave CHAR(64) NOT NULL, cuando DATETIME NOT NULL, KEY idx_clave (clave, cuando)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    private static function error(string $m, string $codigo = ''): array { return ['status' => 'error', 'message' => $m] + ($codigo !== '' ? ['codigo' => $codigo] : []); }
    private static function hora(int $mas = 0): string { return date('Y-m-d H:i:s', time() + $mas); }
    private static function llave(PDO $a, int $acceso, string $quien, int $segundos): string {
        $t = bin2hex(random_bytes(24));
        $a->prepare("INSERT INTO area_sesiones (hash, acceso_id, quien, creado, vence) VALUES (?, ?, ?, ?, ?)")->execute([hash('sha256', $t), $acceso, $quien, self::hora(), self::hora($segundos)]);
        return $t;
    }

    /* ── En el área ── */
    /** '' | cliente | avba, y el nombre de quien entró: [quien, nombre] */
    public static function quien(PDO $a, string $llave): array {
        if (!preg_match('/^[0-9a-f]{48}$/', $llave)) return ['', ''];
        self::asegurar($a);
        $st = $a->prepare("SELECT s.quien, s.acceso_id, COALESCE(c.nombre, '') AS nombre, COALESCE(c.activo, 0) AS activo FROM area_sesiones s LEFT JOIN area_accesos c ON c.id = s.acceso_id WHERE s.hash = ? AND s.vence > ?");
        $st->execute([hash('sha256', $llave), self::hora()]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return !$f || ((int)$f['acceso_id'] > 0 && !(int)$f['activo']) ? ['', ''] : [(string)$f['quien'], (string)$f['nombre']];
    }
    /** El usuario y la contraseña que llegaron por correo → la llave con la que trabaja su navegador */
    public static function entrar(PDO $a, string $usuario, string $clave, string $ip): array {
        self::asegurar($a);
        $usuario = mb_strtolower(trim($usuario)); $clave = trim($clave);
        if ($usuario === '' || $clave === '') return self::error('Escribe tu usuario y tu contraseña.');
        $a->prepare("DELETE FROM area_intentos WHERE cuando < ?")->execute([self::hora(-86400)]);
        $k = [[hash('sha256', 'u|' . $usuario), self::FALLOS], [hash('sha256', 'ip|' . $ip), 40]];
        $st = $a->prepare("SELECT COUNT(*) FROM area_intentos WHERE clave = ? AND cuando > ?");
        foreach ($k as [$c, $tope]) { $st->execute([$c, self::hora(-900)]); if ((int)$st->fetchColumn() >= $tope) return self::error('Demasiados intentos. Espera 15 minutos y vuelve a probar.', 'ESPERA'); }
        $st = $a->prepare("SELECT * FROM area_accesos WHERE usuario = ?"); $st->execute([$usuario]); $f = $st->fetch(PDO::FETCH_ASSOC);
        // Con un usuario que no existe se tarda lo mismo: no se sabe cuáles hay
        $bien = password_verify($clave, $f ? (string)$f['password_hash'] : '$2y$10$0o9F3WoKPIGR4.yX1hXwMeYBdoc8b0/E9RepJQ9Xyzx7TZ1aaHXA6');
        if (!$f || !$bien || !(int)$f['activo']) {
            foreach ($k as [$c]) $a->prepare("INSERT INTO area_intentos (clave, cuando) VALUES (?, ?)")->execute([$c, self::hora()]);
            return self::error('El usuario o la contraseña no son correctos. Cópialos tal como vienen en el correo.');
        }
        $a->prepare("DELETE FROM area_intentos WHERE clave = ?")->execute([$k[0][0]]);
        $a->prepare("DELETE FROM area_sesiones WHERE vence < ?")->execute([self::hora()]);
        $a->prepare("UPDATE area_accesos SET entro = ? WHERE id = ?")->execute([self::hora(), (int)$f['id']]);
        return ['status' => 'success', 'llave' => self::llave($a, (int)$f['id'], 'cliente', self::DIAS_SESION * 86400), 'nombre' => (string)$f['nombre']];
    }

    /* ── En la planta de verdad ── */
    private static function carpeta(): string { return dirname(__DIR__, 2) . '/pruebas/controlaccesos-' . AreaPruebas::CLAVE; }
    /** Lo que dice el config.php del área, si está instalada al lado y es la de esta planta; [] si no */
    private static function datos(): array {
        static $d = null; if ($d !== null) return $d;
        if (defined('AREA_PRUEBAS')) return $d = [];                            // esto ya es el área
        $x = Planta::definesDe(self::carpeta() . '/config/config.php');
        $mia = strlen((string)($x['AREA_SECRETO'] ?? '')) >= 32 && realpath((string)($x['AREA_ORIGEN'] ?? '')) === realpath(dirname(__DIR__)) && ($x['DB_NAME'] ?? '') !== '' && (!defined('DB_NAME') || $x['DB_NAME'] !== DB_NAME);
        return $d = $mia ? $x : [];
    }
    public static function disponible(): bool { return self::datos() !== []; }
    public static function puede(array $usr): bool { return ($usr['rol'] ?? '') === 'ADMIN' && self::disponible(); }
    private static function base(): ?PDO {
        $d = self::datos(); if (!$d) return null;
        try {
            $a = Database::abrir('mysql:host=' . ($d['DB_HOST'] ?? '') . ';dbname=' . $d['DB_NAME'] . ';charset=utf8mb4', (string)($d['DB_USER'] ?? ''), (string)($d['DB_PASS'] ?? ''),
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false, PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '" . date('P') . "'"]);
            // Sólo una base que ya tiene la señal del área: nunca se escribe en la de una planta por una configuración equivocada
            if ((string)$a->query("SELECT valor FROM ca_ajustes WHERE clave = 'area_pruebas'")->fetchColumn() !== '1') return null;
            self::asegurar($a);
            return $a;
        } catch (\Throwable $e) { error_log('[area] ' . $e->getMessage()); return null; }
    }
    /** Lo que se lleva gastado en leer en el área en un mes («2026-12»): se cobra a la misma cuenta. null si no hay área */
    public static function gasto(string $mes): ?array { $a = self::base(); return $a ? GastoLectura::mes($a, $mes) : null; }
    /** La dirección que se manda: la corta (…/pruebas/), que sólo lleva a la portada */
    private static function url(bool $portada = false): string {
        $s = rtrim((string)(self::datos()['SITE_URL'] ?? ''), '/');
        return $portada || !is_file(dirname(self::carpeta()) . '/index.php') ? $s . '/area.html' : dirname($s) . '/';
    }

    public static function accion(PDO $pdo, string $accion, array $p, array $usr): array {
        if (!self::puede($usr)) return self::error('El acceso a la prueba lo manda Administración AVBA.');
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $a = self::base();
        if (!$a) return self::error('El área de pruebas todavía no está lista: ábrela una vez con su enlace y vuelve a intentarlo.');
        switch ($accion) {
            case 'AREA_INVITAR':  return self::invitar($pdo, $a, $p, $usr);
            case 'AREA_REENVIAR': return self::reenviar($pdo, $a, (int)($p['id'] ?? 0), $usr);
            case 'AREA_QUITAR':   return self::quitar($a, (int)($p['id'] ?? 0));
            case 'AREA_ABRIR':    return ['status' => 'success', 'url' => self::url(true) . '#' . self::llave($a, 0, 'avba', self::HORAS_PASE * 3600)];
            case 'AREA_IA':       return self::ia($pdo, $a, !empty($p['activa']));
        }
        return self::lista($pdo, $a);
    }
    private static function lista(PDO $pdo, PDO $a): array {
        $l = array_map(fn($f) => ['id' => (int)$f['id'], 'usuario' => $f['usuario'], 'nombre' => $f['nombre'], 'correo' => $f['correo'], 'creado' => $f['creado'], 'por' => $f['creado_por'], 'enviado' => (string)($f['enviado'] ?? ''),
                                  'envio' => $f['envio'], 'envio_error' => $f['envio_error'], 'entro' => (string)($f['entro'] ?? '')], $a->query("SELECT * FROM area_accesos WHERE activo = 1 ORDER BY id DESC LIMIT 200")->fetchAll());
        $aj = $a->query("SELECT clave, valor FROM ca_ajustes WHERE clave IN ('ia_clave', 'ia_activa', 'area_empresa')")->fetchAll(PDO::FETCH_KEY_PAIR);
        $n = $a->query("SELECT COUNT(*) FROM doc_analisis WHERE cuando >= '" . date('Y-m-01') . "'")->fetchColumn();
        $emp = $a->prepare("SELECT nombre FROM doc_empresas WHERE activo = 1 AND creado_por = ? ORDER BY id DESC LIMIT 20"); $emp->execute([AreaPruebas::DE_LA_PRUEBA]);
        return ['status' => 'success', 'accesos' => $l, 'url' => self::url(), 'correo' => Correo::config() !== null, 'empresas' => $emp->fetchAll(PDO::FETCH_COLUMN),
                'ia' => ['activa' => ($aj['ia_clave'] ?? '') !== '' && ($aj['ia_activa'] ?? '1') !== '0', 'planta' => (new Gemini($pdo))->activo(), 'mes' => (int)$n + (new Gemini($a))->previas()[1], 'tope' => self::TOPE_IA]];
    }
    private static function acceso(PDO $a, int $id): ?array { $st = $a->prepare("SELECT * FROM area_accesos WHERE id = ? AND activo = 1"); $st->execute([$id]); return $st->fetch() ?: null; }

    /** {correo, nombre, aunque?}: a un correo que ya tiene acceso no se le da otro; con «aunque» se le manda una contraseña nueva */
    private static function invitar(PDO $pdo, PDO $a, array $p, array $usr): array {
        $correo = mb_strtolower(trim((string)($p['correo'] ?? ''), " \t\r\n<>\"'"));
        if ($correo === '' || mb_strlen($correo) > 190 || !filter_var($correo, FILTER_VALIDATE_EMAIL)) return self::error('Escribe un correo válido (por ejemplo, contacto@empresa.com).');
        $nombre = mb_substr(textoLibre($p['nombre'] ?? '', 200), 0, 200);
        if (mb_strlen($nombre) < 2) return self::error('Escribe el nombre de la persona o de la empresa que va a probar.');
        if (($t = self::tope($pdo, $usr)) !== '') return self::error($t);
        $st = $a->prepare("SELECT * FROM area_accesos WHERE correo = ? AND activo = 1 ORDER BY id DESC LIMIT 1"); $st->execute([$correo]);
        if ($f = $st->fetch()) {
            if (empty($p['aunque'])) return self::error('A ' . $correo . ' ya se le dio acceso, con el usuario «' . $f['usuario'] . '». ¿Mandarle una contraseña nueva? La anterior deja de servir.', 'YA_CORREO');
            return self::reenviar($pdo, $a, (int)$f['id'], $usr);
        }
        $clave = Documental::claveAlAzar(); $usuario = self::usuarioLibre($a, $nombre);
        $a->prepare("INSERT INTO area_accesos (usuario, password_hash, nombre, correo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?)")
          ->execute([$usuario, password_hash($clave, PASSWORD_DEFAULT), $nombre, $correo, self::hora(), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        return self::mandar($pdo, $a, (array)self::acceso($a, (int)$a->lastInsertId()), $clave, $usr, false);
    }
    private static function reenviar(PDO $pdo, PDO $a, int $id, array $usr): array {
        $f = self::acceso($a, $id); if (!$f) return self::error('Ese acceso ya no está.');
        if (($t = self::tope($pdo, $usr)) !== '') return self::error($t);
        $clave = Documental::claveAlAzar();
        $a->prepare("UPDATE area_accesos SET password_hash = ? WHERE id = ?")->execute([password_hash($clave, PASSWORD_DEFAULT), $id]);
        $a->prepare("DELETE FROM area_sesiones WHERE acceso_id = ?")->execute([$id]);
        return self::mandar($pdo, $a, $f, $clave, $usr, true);
    }
    private static function quitar(PDO $a, int $id): array {
        $f = self::acceso($a, $id); if (!$f) return ['status' => 'success', 'message' => 'Ese acceso ya no estaba.'];
        $a->prepare("UPDATE area_accesos SET activo = 0 WHERE id = ?")->execute([$id]);
        $a->prepare("DELETE FROM area_sesiones WHERE acceso_id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => '«' . $f['usuario'] . '» ya no entra a la prueba.'];
    }
    private static function tope(PDO $pdo, array $usr): string { return (new Correo($pdo))->cuantos($usr, 'acceso_prueba', 3600) >= self::POR_HORA ? 'Ya mandaste ' . self::POR_HORA . ' accesos en la última hora: espera un poco.' : ''; }
    /** «Quantum Energy» → quantum; si ya está, quantum2… */
    private static function usuarioLibre(PDO $a, string $nombre): string {
        $t = strtr(mb_strtolower($nombre), ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
        $pal = array_values(array_filter(preg_split('/[^a-z0-9]+/', $t) ?: [], fn($x) => strlen($x) > 2 && !in_array($x, ['ing', 'lic', 'arq', 'grupo', 'empresa', 'los', 'las', 'del'], true)));
        $u = substr($pal[0] ?? 'invitado', 0, 24);
        $st = $a->prepare("SELECT COUNT(*) FROM area_accesos WHERE usuario = ?");
        for ($i = 1; $i < 500; $i++) { $x = $u . ($i > 1 ? $i : ''); $st->execute([$x]); if (!(int)$st->fetchColumn()) return $x; }
        return $u . '.' . bin2hex(random_bytes(3));
    }
    /** El correo con su usuario y su contraseña. A la pantalla regresan los dos, por si el correo no sale (o para dárselos en persona) */
    private static function mandar(PDO $pdo, PDO $a, array $f, string $clave, array $usr, bool $otra): array {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); $url = self::url(); $planta = Planta::nombrePublico(); $corta = Planta::nombrePublico(false);
        $caja = 'padding:0 14px 10px;font-family:Consolas,Menlo,monospace;font-size:20px;font-weight:bold'; $li = fn(string $x) => '<li style="margin:3px 0">' . $x . '</li>';
        $dentro = '<p style="margin:0 0 12px">Hola, <b>' . $h($f['nombre']) . '</b>: ' . ($otra ? 'esta es tu <b>contraseña nueva</b> para el área de pruebas. La anterior ya no sirve.'
                : 'aquí está tu acceso al <b>área de pruebas</b> del control de accesos de la planta ' . $h($planta) . '. Vas a poder crear tu empresa, subir sus documentos, validarlos y ver quién puede entrar a la planta.') . '</p>'
                . '<table style="border-collapse:collapse;width:100%;background:#f3f6fa;border-radius:10px;margin:0 0 14px;font-size:15px">'
                . '<tr><td style="padding:12px 14px 4px;color:#5a6072;font-size:13px">Tu usuario</td></tr><tr><td style="' . $caja . '">' . $h($f['usuario']) . '</td></tr>'
                . '<tr><td style="padding:4px 14px;color:#5a6072;font-size:13px">Tu contraseña</td></tr><tr><td style="' . $caja . '">' . $h($clave) . '</td></tr></table>'
                . '<p style="text-align:center;margin:18px 0"><a href="' . $h($url) . '" style="display:inline-block;background:#1565C0;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 24px;border-radius:8px;font-size:16px">Entrar a la prueba</a></p>'
                . '<p style="margin:0 0 16px;font-size:12px;color:#5a6072;text-align:center">Si el botón no abre, copia esta dirección en tu navegador:<br><a href="' . $h($url) . '" style="color:#1565C0;word-break:break-all">' . $h($url) . '</a></p>'
                . ($otra ? '' : '<p style="margin:0 0 4px;font-weight:bold">Qué puedes hacer</p><ol style="margin:4px 0 14px;padding-left:20px">'
                    . $li('Crea tu empresa y registra a las personas que van a trabajar en la planta.')
                    . $li('Sube los documentos de la empresa (SUA, REPSE y carta responsiva) y los de cada persona. Si no los tienes a la mano, hay documentos de ejemplo.')
                    . $li('Cambia al papel de AVBA y valida cada documento.')
                    . $li('En la caseta, haz pasar a cada persona: verde si todo está aprobado, rojo si le falta algo o no viene en el SUA.') . '</ol>')
                . '<p style="margin:12px 0 0;font-size:13px;color:#5a6072">Es una prueba: nada llega a la planta. Usa los documentos de ejemplo y no subas papeles de personas reales, porque los demás que tienen acceso ven lo mismo que tú. Funciona mejor en una computadora.</p>';
        $texto = 'Hola, ' . $f['nombre'] . ': ' . ($otra ? 'esta es tu contraseña nueva para el' : 'este es tu acceso al') . ' área de pruebas del control de accesos de la planta ' . $planta . '. Entra a ' . $url . ' con tu usuario: ' . $f['usuario'] . ' y tu contraseña: ' . $clave . ' . Es una prueba: nada llega a la planta.';
        $titulo = ($otra ? 'Tu contraseña nueva' : 'Tu acceso') . ' · Área de pruebas · ' . $corta;
        $r = (new Correo($pdo))->accesoPrueba($usr, (string)$f['correo'], $titulo, $dentro, $texto, (int)$f['id']);
        $a->prepare("UPDATE area_accesos SET enviado = ?, envio = ?, envio_error = ? WHERE id = ?")->execute([self::hora(), $r['ok'] ? 'enviado' : 'error', $r['ok'] ? '' : mb_substr((string)$r['message'], 0, 300), (int)$f['id']]);
        return ['status' => 'success', 'id' => (int)$f['id'], 'nombre' => (string)$f['nombre'], 'correo' => (string)$f['correo'], 'usuario' => (string)$f['usuario'], 'clave' => $clave, 'url' => $url, 'enviado' => $r['ok'],
                'message' => $r['ok'] ? 'Se mandó ' . ($otra ? 'la contraseña nueva' : 'el acceso') . ' a ' . $f['correo'] . '.' : 'El correo no salió (por qué, se ve en «Cuentas», «Últimos envíos»). Copia el acceso y mándaselo por otro medio.'];
    }
    /** Que el área lea los documentos con la clave de Gemini de la planta: lo enciende Administración, porque se cobra a la misma cuenta */
    private static function ia(PDO $pdo, PDO $a, bool $si): array {
        $d = self::datos();
        if (!$si) { $a->exec("DELETE FROM ca_ajustes WHERE clave LIKE 'ia\\_%'"); return ['status' => 'success', 'message' => 'Apagada: en la prueba, los documentos se revisan a mano.'] + self::lista($pdo, $a); }
        if (!(new Gemini($pdo))->prestar($a, (string)($d['DB_PASS'] ?? ''), (string)$d['DB_NAME'], self::TOPE_IA, self::TOPE_MES_IA)) return self::error('Primero conecta la clave de la planta, en «Lectura automática».');
        return ['status' => 'success', 'message' => 'Encendida: en la prueba, cada documento se lee solo en cuanto llega (a lo más ' . self::TOPE_IA . ' al día).'] + self::lista($pdo, $a);
    }
}
