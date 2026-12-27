<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Pagos de nómina del control de asistencia (cuidado 36)

   Pedido del usuario: «necesito un apartado de pagos de nómina en donde me muestre la cantidad total que debo pagar por persona,
   así como los datos de pago que subió cada uno. Adicional, adjuntar el comprobante de pago». Sus respuestas: el sueldo es por
   DÍA LABORADO (las faltas no se pagan), se anota POR PUESTO (y a quien gane distinto, el suyo) y el Infonavit y el «otro
   descuento» de su ficha se restan CADA SEMANA.

   Por persona y semana de la nómina (de domingo a sábado):
     total = días laborados × sueldo por día (el suyo o el de su puesto) + apoyo a foráneos + bonos − descuentos (la plantilla de la
             semana) − Infonavit − otro descuento (de su ficha)
   Los días, el apoyo, los bonos y los descuentos son los de la pestaña Semana (Asistencia::semana): el mismo cálculo.

   · Sueldos (tabla asis_sueldos): por puesto (tipo P, la clave del puesto en mayúsculas sin acentos) o de una persona (tipo C;
     monto NULL: vuelve al de su puesto), cada uno desde la semana de la nómina que empieza en «desde» (su domingo). Cambiarlo no
     toca las semanas anteriores: cada semana usa el último que valía en su domingo (como el apoyo a foráneos). Nada se borra.
   · Datos de pago: los del registro por enlace aprobado de cada colaborador (api/RegistroAvba.php: CDU) o los que captura Nómina
     en su tarjeta (tabla asis_cuentas_pago: una CLABE, un número de TARJETA de débito o un número de cuenta, con su banco y su
     titular; pedido del usuario, con la foto de la tarjeta de un supervisor: no todos tienen CLABE); vale el más reciente de los
     dos. En la lista sólo el banco, el tipo y los últimos 4 números; el número completo, con ASIS_CUENTA_PAGO {colaborador_id}.
   · Pagos (tabla asis_pagos): uno vigente por persona y semana, con lo que se pagó, lo que daba el cálculo y su desglose en ese
     momento (si después cambia la semana, se avisa), la fecha, una referencia y el COMPROBANTE (PDF o foto; opcional) en
     uploads/accesos/pagos/AAAA/MM/ (cerrada al acceso directo: descargar.php?tipo=pago_comprobante, sólo Nómina y ADMIN).
     Quitar un pago lo deja en el historial (vigente NULL) con quién y por qué; su archivo se queda.
   Sólo Nómina y Administración AVBA (Asistencia::puedeAdministrar), en las dos plantas.
   ══════════════════════════════════════════════════════════════ */

class PagosNomina {
    private PDO $pdo;
    public const MAX_SUELDO = 100000;                 // pesos por día: más que eso es un error de dedo
    public const MAX_PAGO = 1000000;
    public const MAX_COMPROBANTE = 10 * 1048576;      // 10 MB
    private const CARPETA = 'pagos';

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    /** Las tablas nacen completas (el hosting no deja ALTER). Fuera de cualquier transacción. */
    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (!empty($hecho[$k])) return;
        Asistencia::asegurar($pdo);                           // los colaboradores (en una planta recién instalada todavía no existen)
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_sueldos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               tipo           CHAR(1)       NOT NULL,              -- P: de un puesto · C: de un colaborador
               puesto         VARCHAR(150)  NOT NULL DEFAULT '',   -- la clave del puesto (mayúsculas sin acentos)
               colaborador_id INT           NOT NULL DEFAULT 0,
               desde          DATE          NOT NULL,              -- el domingo de la semana de la nómina desde la que vale
               monto          DECIMAL(10,2) NULL,                  -- pesos por día laborado; NULL (de un colaborador): el de su puesto
               cambiado       DATETIME      NOT NULL,
               usuario        VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150)  NOT NULL DEFAULT '',
               KEY idx_puesto (tipo, puesto, desde, id),
               KEY idx_colaborador (tipo, colaborador_id, desde, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_pagos (
               id                 INT AUTO_INCREMENT PRIMARY KEY,
               semana             DATE          NOT NULL,          -- el domingo de la semana de la nómina
               colaborador_id     INT           NOT NULL,
               vigente            TINYINT(1)    NULL DEFAULT 1,    -- 1 | NULL (se quitó): un solo pago vigente por persona y semana
               monto              DECIMAL(12,2) NOT NULL,          -- lo que se pagó
               calculado          DECIMAL(12,2) NOT NULL,          -- lo que daba el cálculo al registrar el pago
               detalle            TEXT          NULL,              -- el desglose en ese momento (JSON)
               fecha_pago         DATE          NOT NULL,
               referencia         VARCHAR(150)  NOT NULL DEFAULT '',
               comprobante        VARCHAR(255)  NOT NULL DEFAULT '',   -- la ruta dentro de uploads/accesos/
               comprobante_nombre VARCHAR(200)  NOT NULL DEFAULT '',   -- el nombre del archivo como llegó
               comprobante_tipo   VARCHAR(10)   NOT NULL DEFAULT '',   -- pdf | jpg | png | webp
               registrado         DATETIME      NOT NULL,
               usuario            VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre     VARCHAR(150)  NOT NULL DEFAULT '',
               quitado            DATETIME      NULL,
               quitado_por        VARCHAR(150)  NOT NULL DEFAULT '',
               quitado_motivo     VARCHAR(300)  NOT NULL DEFAULT '',
               UNIQUE KEY uq_vigente (semana, colaborador_id, vigente),
               KEY idx_semana (semana, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Los datos de pago que captura Nómina: uno vigente por colaborador; cambiarlos o quitarlos deja el anterior en el historial
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_cuentas_pago (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               colaborador_id INT           NOT NULL,
               vigente        TINYINT(1)    NULL DEFAULT 1,        -- 1 | NULL (se cambió o se quitó)
               tipo           CHAR(1)       NOT NULL,              -- C: CLABE · T: tarjeta de débito · N: número de cuenta
               numero         VARCHAR(20)   NOT NULL,              -- sólo números
               banco          VARCHAR(80)   NOT NULL DEFAULT '',
               titular        VARCHAR(150)  NOT NULL DEFAULT '',
               nota           VARCHAR(300)  NOT NULL DEFAULT '',
               capturado      DATETIME      NOT NULL,
               usuario        VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150)  NOT NULL DEFAULT '',
               quitado        DATETIME      NULL,
               quitado_por    VARCHAR(150)  NOT NULL DEFAULT '',
               UNIQUE KEY uq_vigente (colaborador_id, vigente)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /* ── Utilidades ─────────────────────────────────────────────────────────────── */
    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    private static function ahoraTexto(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private static function fechaValida($f): bool {
        return is_string($f) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]) && $f >= '2020-01-01';
    }
    private static function fechaTexto(string $f): string { return substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4); }
    private static function pesos(float $n): string { return '$' . number_format($n, 2); }
    private static function error(string $m): array { return ['status' => 'error', 'message' => $m]; }
    private static function sinPermiso(): array { return self::error('Sólo Nómina y Administración AVBA manejan los pagos de nómina.'); }
    /** La semana de la nómina (su domingo) de una fecha; sin fecha válida, la de hoy. */
    private static function semanaDe($f): string { return Asistencia::inicioDeNomina(self::fechaValida($f) ? (string)$f : self::hoy()); }
    /** «domingo 06/12/2026» */
    private static function diaYFecha(string $f): string {
        $d = [1 => 'lunes', 2 => 'martes', 3 => 'miércoles', 4 => 'jueves', 5 => 'viernes', 6 => 'sábado', 7 => 'domingo'];
        return $d[(int)date('N', strtotime($f . ' 12:00:00'))] . ' ' . self::fechaTexto($f);
    }
    /** La clave de un puesto: mayúsculas sin acentos y sin espacios de más («Paramédicos» = «PARAMEDICOS»). */
    public static function clavePuesto(string $p): string { return mb_substr(trim((string)preg_replace('/\s+/u', ' ', textoEstandar($p))), 0, 150); }
    /** Cómo se lee un puesto en las pestañas de Pagos: «CONTROL DE ACCESO» → «Control de acceso» (sólo la primera letra en mayúscula). */
    public static function tituloPuesto(string $k): string { $t = mb_strtolower($k, 'UTF-8'); return mb_strtoupper(mb_substr($t, 0, 1, 'UTF-8'), 'UTF-8') . mb_substr($t, 1, null, 'UTF-8'); }
    /** Un monto en pesos: float, '' (en blanco) o null (no se entiende). «$1,250.50» vale. */
    private static function monto($v): float|string|null {
        $t = trim(str_replace(['$', ',', ' ', 'MXN', 'mxn'], '', (string)$v));
        if ($t === '') return '';
        if (!is_numeric($t)) return null;
        return round((float)$t, 2);
    }

    /* ── Sueldos ────────────────────────────────────────────────────────────────── */

    /** Lo que vale en la semana $semana: [P => [puesto => {monto, desde, cambiado, por}], C => [colaborador_id => {monto|null, desde, …}]]. */
    private function sueldosDe(string $semana): array {
        $st = $this->pdo->prepare("SELECT * FROM asis_sueldos WHERE desde <= ? ORDER BY desde, id");
        $st->execute([$semana]);
        $r = ['P' => [], 'C' => []];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $v = ['monto' => $f['monto'] === null ? null : round((float)$f['monto'], 2), 'desde' => (string)$f['desde'],
                  'cambiado' => (string)$f['cambiado'], 'por' => (string)$f['usuario_nombre']];
            if ($f['tipo'] === 'P') $r['P'][(string)$f['puesto']] = $v;
            else $r['C'][(int)$f['colaborador_id']] = $v;
        }
        return $r;
    }

    /**
     * ASIS_SUELDO_GUARDAR {puesto, monto, desde} (el sueldo por día de un puesto) o {colaborador_id, monto, desde} (el suyo; monto en
     * blanco: vuelve al de su puesto). Vale desde la semana de la nómina de «desde» en adelante.
     */
    public function sueldoGuardar(array $p, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $desde = self::semanaDe($p['desde'] ?? null);
        $cid = (int)($p['colaborador_id'] ?? 0);
        $v = self::monto($p['monto'] ?? '');
        if ($v === null || ($v !== '' && ($v < 0 || $v > self::MAX_SUELDO)) || ($v === '' && !$cid))
            return self::error('Escribe el sueldo por día en pesos, sólo con números (por ejemplo 450).');
        if ($cid) {
            $st = $this->pdo->prepare("SELECT nombre FROM asis_colaboradores WHERE id = ?");
            $st->execute([$cid]);
            $nombre = $st->fetchColumn();
            if ($nombre === false) return self::error('Ese colaborador no existe.');
            $this->pdo->prepare("INSERT INTO asis_sueldos (tipo, puesto, colaborador_id, desde, monto, cambiado, usuario, usuario_nombre) VALUES ('C', '', ?, ?, ?, ?, ?, ?)")
                      ->execute([$cid, $desde, $v === '' ? null : $v, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? '')]);
            return ['status' => 'success', 'message' => 'Desde la semana del ' . self::diaYFecha($desde) . ', ' . $nombre
                    . ($v === '' ? ' gana el sueldo de su puesto.' : ' gana ' . self::pesos((float)$v) . ' por día laborado (el suyo, no el de su puesto).')
                    . ' Las semanas anteriores se quedan con el que tenían.'];
        }
        $puesto = self::clavePuesto((string)($p['puesto'] ?? ''));
        if ($puesto === '') return self::error('Elige el puesto.');
        $this->pdo->prepare("INSERT INTO asis_sueldos (tipo, puesto, colaborador_id, desde, monto, cambiado, usuario, usuario_nombre) VALUES ('P', ?, 0, ?, ?, ?, ?, ?)")
                  ->execute([$puesto, $desde, $v, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? '')]);
        return ['status' => 'success', 'message' => 'Desde la semana del ' . self::diaYFecha($desde) . ', el sueldo por día de ' . $puesto . ' es de '
                . self::pesos((float)$v) . '. Las semanas anteriores se quedan con el que tenían.'];
    }

    /* ── Datos de pago (el registro por enlace —CDU— o lo que captura Nómina) ─────── */

    public const TIPOS_CUENTA = ['C' => 'CLABE', 'T' => 'Tarjeta', 'N' => 'Cuenta'];

    /** El dígito de Luhn de un número de tarjeta (el último): así un número mal copiado no se guarda. */
    public static function luhnValido(string $n): bool {
        if (!preg_match('/^[0-9]{12,19}$/', $n)) return false;
        $s = 0; $par = false;
        for ($i = strlen($n) - 1; $i >= 0; $i--) {
            $d = (int)$n[$i];
            if ($par) { $d *= 2; if ($d > 9) $d -= 9; }
            $s += $d; $par = !$par;
        }
        return $s % 10 === 0;
    }
    /** Los bancos para elegir (sin repetir) */
    public static function bancos(): array { $b = array_values(array_unique(RegistroAvba::BANCOS)); sort($b); return $b; }

    /**
     * [colaborador_id => {origen registro|manual, tipo C|T|N, tipo_texto, banco, fin, clabe_fin, titular, nota, cuando, por}]: el más
     * reciente entre el último registro aprobado (CDU) y lo que capturó Nómina. Nunca el número completo.
     */
    private function cuentas(): array {
        $r = [];
        if (RegistroAvba::disponible()) {
            RegistroAvba::asegurar($this->pdo);
            $st = $this->pdo->query("SELECT id, colaborador_id, clabe, titular, recibido, revisado FROM asis_registros WHERE estado = 'A' AND colaborador_id > 0 ORDER BY revisado, id");
            while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
                $c = (string)$f['clabe'];
                if ($c === '') continue;
                $r[(int)$f['colaborador_id']] = ['origen' => 'registro', 'registro' => (int)$f['id'], 'tipo' => 'C', 'tipo_texto' => 'CLABE', 'banco' => RegistroAvba::banco($c),
                                                 'fin' => substr($c, -4), 'clabe_fin' => substr($c, -4), 'titular' => (string)$f['titular'], 'nota' => '',
                                                 'cuando' => (string)($f['revisado'] ?: $f['recibido']), 'por' => '', 'recibido' => (string)$f['recibido']];
            }
        }
        $st = $this->pdo->query("SELECT * FROM asis_cuentas_pago WHERE vigente = 1");
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $cid = (int)$f['colaborador_id'];
            if (isset($r[$cid]) && $r[$cid]['cuando'] > (string)$f['capturado']) continue;      // el registro aprobado después gana
            $n = (string)$f['numero'];
            $r[$cid] = ['origen' => 'manual', 'tipo' => (string)$f['tipo'], 'tipo_texto' => self::TIPOS_CUENTA[$f['tipo']] ?? 'Cuenta', 'banco' => (string)$f['banco'],
                        'fin' => substr($n, -4), 'clabe_fin' => substr($n, -4), 'titular' => (string)$f['titular'], 'nota' => (string)$f['nota'],
                        'cuando' => (string)$f['capturado'], 'por' => (string)$f['usuario_nombre']];
        }
        return $r;
    }

    /** ASIS_CUENTA_PAGO {colaborador_id} (GET): sus datos de pago CON el número completo (para copiarlo o cambiarlo). */
    public function cuentaPago(array $p, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $cid = (int)($p['colaborador_id'] ?? 0);
        $c = $this->cuentas()[$cid] ?? null;
        if (!$c) return ['status' => 'success', 'cuenta' => null];
        if ($c['origen'] === 'registro') {
            $st = $this->pdo->prepare("SELECT clabe FROM asis_registros WHERE id = ?");
            $st->execute([$c['registro']]);
            $c['numero'] = (string)$st->fetchColumn();
        } else {
            $st = $this->pdo->prepare("SELECT numero FROM asis_cuentas_pago WHERE colaborador_id = ? AND vigente = 1");
            $st->execute([$cid]);
            $c['numero'] = (string)$st->fetchColumn();
        }
        return ['status' => 'success', 'cuenta' => $c];
    }

    /**
     * ASIS_CUENTA_PAGO_GUARDAR {colaborador_id, tipo C|T|N, numero, banco, titular, nota} o {colaborador_id, quitar: 1}: los datos de
     * pago que captura Nómina. La CLABE se revisa con su dígito de control (y su banco sale de sus 3 primeros números), la tarjeta con su
     * dígito de Luhn (16 números; 15 de American Express), la cuenta de 8 a 20 números. Lo anterior queda en el historial.
     */
    public function cuentaPagoGuardar(array $p, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $cid = (int)($p['colaborador_id'] ?? 0);
        $st = $this->pdo->prepare("SELECT nombre FROM asis_colaboradores WHERE id = ?");
        $st->execute([$cid]);
        $nombre = $st->fetchColumn();
        if ($nombre === false) return self::error('Ese colaborador no existe.');
        $quien = (string)($usr['nombre'] ?? $usr['usuario'] ?? '');
        if (!empty($p['quitar'])) {
            $st = $this->pdo->prepare("UPDATE asis_cuentas_pago SET vigente = NULL, quitado = ?, quitado_por = ? WHERE colaborador_id = ? AND vigente = 1");
            $st->execute([self::ahoraTexto(), $quien, $cid]);
            if (!$st->rowCount()) return self::error($nombre . ' no tiene datos de pago capturados por Nómina.');
            $queda = $this->cuentas()[$cid] ?? null;
            return ['status' => 'success', 'message' => 'Se quitaron los datos de pago que capturó Nómina para ' . $nombre . '.'
                    . ($queda ? ' Queda la cuenta de su registro (' . $queda['banco'] . ' ···· ' . $queda['fin'] . ').' : ' Ya no tiene datos de pago.')];
        }
        $tipo = strtoupper(trim((string)($p['tipo'] ?? '')));
        if (!isset(self::TIPOS_CUENTA[$tipo])) return self::error('Elige si es CLABE, tarjeta o número de cuenta.');
        $num = preg_replace('/[\s\-.]/', '', (string)($p['numero'] ?? ''));
        if ($num === '' || !ctype_digit($num)) return self::error('Escribe el número sólo con números (sin letras).');
        $banco = mb_substr(textoEstandar(textoLibre($p['banco'] ?? '', 80)), 0, 80);
        foreach (self::bancos() as $b) if (textoEstandar($b) === $banco) $banco = $b;     // «bbva mexico» = «BBVA MÉXICO», como en la lista
        if ($tipo === 'C') {
            if (strlen($num) !== 18) return self::error('La CLABE tiene 18 números y ésta trae ' . strlen($num) . '.');
            if (!RegistroAvba::clabeValida($num)) return self::error('Esa CLABE no es válida (su último número no cuadra): revisa que esté bien copiada.');
            $banco = RegistroAvba::banco($num);
        } elseif ($tipo === 'T') {
            if (strlen($num) !== 16 && strlen($num) !== 15) return self::error('El número de la tarjeta tiene 16 números y éste trae ' . strlen($num) . '.');
            if (!self::luhnValido($num)) return self::error('Ese número de tarjeta no es válido (su último número no cuadra): revisa que esté bien copiado.');
        } else {
            if (strlen($num) < 8 || strlen($num) > 20) return self::error('El número de cuenta debe tener de 8 a 20 números.');
        }
        if ($tipo !== 'C' && $banco === '') return self::error('Escribe o elige el banco.');
        $titular = mb_substr(trim((string)preg_replace('/\s+/u', ' ', textoEstandar(textoLibre($p['titular'] ?? '', 150)))), 0, 150);
        if ($titular === '' || preg_match('/[0-9]/', $titular)) return self::error('Escribe a nombre de quién está (nombre y apellidos, sin números).');
        $nota = textoLibre($p['nota'] ?? '', 300);
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("UPDATE asis_cuentas_pago SET vigente = NULL, quitado = ?, quitado_por = ? WHERE colaborador_id = ? AND vigente = 1")
                      ->execute([self::ahoraTexto(), $quien, $cid]);
            $this->pdo->prepare("INSERT INTO asis_cuentas_pago (colaborador_id, vigente, tipo, numero, banco, titular, nota, capturado, usuario, usuario_nombre)
                                 VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)")
                      ->execute([$cid, $tipo, $num, $banco, $titular, $nota, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), $quien]);
            $this->pdo->commit();
        } catch (\Throwable $e) { $this->pdo->rollBack(); throw $e; }
        return ['status' => 'success', 'message' => 'Datos de pago de ' . $nombre . ': ' . self::TIPOS_CUENTA[$tipo] . ' ' . $banco . ' ···· ' . substr($num, -4)
                . ' a nombre de ' . $titular . '.' . (!Asistencia::mismaPersona($titular, (string)$nombre) ? ' Ojo: está a nombre de otra persona.' : '')];
    }

    /* ── El cálculo de la semana ────────────────────────────────────────────────── */

    /** Los pagos vigentes de una semana: [colaborador_id => fila]. */
    private function pagosDe(string $semana): array {
        $st = $this->pdo->prepare("SELECT * FROM asis_pagos WHERE semana = ? AND vigente = 1");
        $st->execute([$semana]);
        $r = [];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) $r[(int)$f['colaborador_id']] = $f;
        return $r;
    }
    private static function pagoDeFila(array $f): array {
        return ['id' => (int)$f['id'], 'monto' => round((float)$f['monto'], 2), 'calculado' => round((float)$f['calculado'], 2),
                'fecha' => (string)$f['fecha_pago'], 'referencia' => (string)$f['referencia'], 'tipo' => (string)$f['comprobante_tipo'],
                'archivo' => (string)$f['comprobante_nombre'], 'con_comprobante' => (string)$f['comprobante'] !== '',
                'registrado' => (string)$f['registrado'], 'por' => (string)$f['usuario_nombre']];
    }

    /**
     * ASIS_PAGOS {desde, planta_id}: lo que hay que pagarle a cada persona en la semana de la nómina de «desde», con su desglose, sus
     * datos de pago y su pago (si ya se registró). Los días, el apoyo, los bonos y los descuentos, los de la pestaña Semana.
     */
    public function semana(array $p, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $desde = self::semanaDe($p['desde'] ?? null);
        $s = (new Asistencia($this->pdo))->semana(['desde' => $desde, 'planta_id' => (int)($p['planta_id'] ?? 0)], $usr);
        if (($s['status'] ?? '') !== 'success') return $s;
        $sueldos = $this->sueldosDe($desde);
        $cuentas = $this->cuentas();
        $pagos = $this->pagosDe($desde);
        $conRegistro = RegistroAvba::disponible();

        // Los puestos: los de la gente de la semana y (CDU) los de la lista de puestos del personal de AVBA. «titulo»: como se lee en
        // las pestañas de Pagos (el de la lista, con sus acentos: «Paramédicos»; si no está en la lista, «Control de acceso»)
        $puestos = [];
        foreach (Planta::puestosAvba() as $x) { $k = self::clavePuesto($x); if ($k !== '') $puestos[$k] = ['clave' => $k, 'nombre' => $k, 'titulo' => trim((string)$x), 'personas' => 0]; }
        $personas = [];
        $tot = ['personas' => 0, 'total' => 0.0, 'pagado' => 0.0, 'pagados' => 0, 'por_pagar' => 0.0, 'pendientes' => 0, 'sin_sueldo' => 0, 'sin_cuenta' => 0, 'cambiaron' => 0];
        // (cuidado 37) lo de cada turno: D día, N noche, S sin turno todavía, U un solo turno (sólo en la planta que los separa)
        $conTurno = !empty($s['turnos']);
        $porTurno = [];
        foreach ($s['colaboradores'] as $c) {
            $cid = (int)$c['id'];
            $kp = self::clavePuesto((string)$c['puesto']);
            if ($kp !== '') { $puestos[$kp] = ($puestos[$kp] ?? ['clave' => $kp, 'nombre' => $kp, 'titulo' => self::tituloPuesto($kp), 'personas' => 0]); $puestos[$kp]['personas']++; }
            // Su sueldo por día: el suyo (si tiene y no volvió al de su puesto) o el de su puesto
            $propio = $sueldos['C'][$cid] ?? null;
            if ($propio && $propio['monto'] === null) $propio = null;
            $delPuesto = $kp !== '' ? ($sueldos['P'][$kp] ?? null) : null;
            $dia = $propio ? $propio['monto'] : ($delPuesto ? $delPuesto['monto'] : null);
            $dias = (int)$c['asistencias'];
            $sueldo = $dia === null ? 0.0 : round($dias * $dia, 2);
            $apoyo = round((float)($c['apoyo'] ?? 0), 2);
            $bonos = round((float)($c['bonos'] ?? 0), 2);
            $desc = round((float)($c['descuentos'] ?? 0), 2);
            $inf = $c['infonavit'] && $c['infonavit_monto'] !== null ? round((float)$c['infonavit_monto'], 2) : 0.0;
            $otro = $c['otro_descuento'] && $c['otro_monto'] !== null ? round((float)$c['otro_monto'], 2) : 0.0;
            $total = round($sueldo + $apoyo + $bonos - $desc - $inf - $otro, 2);
            $avisos = [];
            if ($dia === null && $dias > 0) {
                $avisos[] = $kp === '' ? 'No tiene puesto ni sueldo propio: ponle su sueldo por día (o su puesto en Colaboradores).'
                                       : 'El puesto ' . $kp . ' no tiene sueldo por día: ponlo en «Sueldo por día de cada puesto».';
                $tot['sin_sueldo']++;
            }
            if ($c['infonavit'] && $c['infonavit_monto'] === null) $avisos[] = 'Tiene Infonavit sin monto en su ficha: no se le resta nada.';
            if ($c['otro_descuento'] && $c['otro_monto'] === null) $avisos[] = 'Tiene «' . $c['otro_concepto'] . '» sin monto en su ficha: no se le resta nada.';
            $pend = (int)$c['sin_marcar'] + (int)($c['sin_entrada'] ?? 0);
            if ($pend) $avisos[] = $pend . ($pend === 1 ? ' día sin marcar o sin entrada' : ' días sin marcar o sin entrada') . ' en la semana: revisa la pestaña Semana antes de pagar.';
            if ($total < 0) $avisos[] = 'El total sale negativo: revisa sus descuentos.';
            $cuenta = $cuentas[$cid] ?? null;
            if ($cuenta) $cuenta['titular_distinto'] = $cuenta['titular'] !== '' && !Asistencia::mismaPersona($cuenta['titular'], (string)$c['nombre']);
            $pago = isset($pagos[$cid]) ? self::pagoDeFila($pagos[$cid]) : null;
            if ($pago) {
                $tot['pagados']++; $tot['pagado'] += $pago['monto'];
                if (abs($pago['calculado'] - $total) > 0.004) {
                    $pago['cambio'] = true; $tot['cambiaron']++;
                    $avisos[] = 'Se pagó con el cálculo de ' . self::pesos($pago['calculado']) . ' y ahora da ' . self::pesos($total) . ': cambió algo de su semana después del pago.';
                }
            } elseif ($total > 0) {
                $tot['pendientes']++; $tot['por_pagar'] += $total;
                if (!$cuenta) $tot['sin_cuenta']++;
            }
            $tot['personas']++; $tot['total'] += $total;
            if ($conTurno) {
                $g = !$c['con_turno'] ? 'U' : ($c['turno'] !== '' ? $c['turno'] : 'S');
                $porTurno[$g] = $porTurno[$g] ?? ['personas' => 0, 'total' => 0.0, 'pagado' => 0.0, 'pagados' => 0, 'por_pagar' => 0.0];
                $porTurno[$g]['personas']++; $porTurno[$g]['total'] += $total;
                if ($pago) { $porTurno[$g]['pagados']++; $porTurno[$g]['pagado'] += $pago['monto']; }
                elseif ($total > 0) $porTurno[$g]['por_pagar'] += $total;
            }
            // Cada día de la semana (para el reporte en Excel): A asistió, F falta, SE sin entrada (su credencial no pasó por la caseta), '' sin marcar
            $marcas = [];
            foreach ((array)($c['marcas'] ?? []) as $fecha => $e) $marcas[$fecha] = $e !== '' ? (string)$e : (in_array($fecha, (array)($c['sin_entrada_dias'] ?? []), true) ? 'SE' : '');
            $personas[] = ($conTurno ? ['turno' => (string)$c['turno'], 'con_turno' => (bool)$c['con_turno']] : []) + ['id' => $cid, 'numero' => (string)$c['numero'], 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'], 'puesto_clave' => $kp,
                           'planta' => (string)$c['planta'], 'activo' => (bool)$c['activo'], 'foraneo' => (bool)$c['foraneo'],
                           'dias' => $dias, 'faltas' => (int)$c['faltas'], 'pendientes_dias' => $pend,
                           'sueldo_dia' => $dia, 'sueldo_de' => $propio ? 'propio' : ($delPuesto ? 'puesto' : ''),
                           'sueldo_propio' => $propio ? ['monto' => $propio['monto'], 'desde' => $propio['desde']] : null,
                           'sueldo' => $sueldo, 'apoyo' => $apoyo, 'bonos' => $bonos, 'descuentos' => $desc, 'concepto' => (string)($c['concepto'] ?? ''),
                           'infonavit' => $inf, 'infonavit_sin_monto' => $c['infonavit'] && $c['infonavit_monto'] === null,
                           'otro' => $otro, 'otro_concepto' => $c['otro_descuento'] ? (string)$c['otro_concepto'] : '',
                           'total' => $total, 'avisos' => $avisos, 'cuenta' => $cuenta, 'pago' => $pago, 'marcas' => (object)$marcas];
        }
        foreach ($puestos as $k => &$x) $x['sueldo'] = $sueldos['P'][$k] ?? null;
        unset($x);
        $deLaLista = array_map([self::class, 'clavePuesto'], Planta::puestosAvba());
        $puestos = array_values(array_filter($puestos, fn($x) => $x['personas'] > 0 || $x['sueldo'] !== null || in_array($x['clave'], $deLaLista, true)));
        // Primero los de la lista de puestos de la planta, en su orden (las pestañas de Pagos van así); después los demás, por nombre
        $pos = array_flip($deLaLista);
        usort($puestos, fn($a, $b) => [$pos[$a['clave']] ?? PHP_INT_MAX, $a['clave']] <=> [$pos[$b['clave']] ?? PHP_INT_MAX, $b['clave']]);
        foreach (['total', 'pagado', 'por_pagar'] as $k) $tot[$k] = round($tot[$k], 2);
        foreach ($porTurno as &$x) foreach (['total', 'pagado', 'por_pagar'] as $k) $x[$k] = round($x[$k], 2);
        unset($x);
        if ($conTurno) $tot['por_turno'] = (object)$porTurno;
        return ['status' => 'success', 'desde' => $desde, 'hasta' => $s['hasta'], 'hoy' => $s['hoy'], 'planta_id' => $s['planta_id'], 'planta' => $s['planta'],
                'personas' => $personas, 'puestos' => $puestos, 'totales' => $tot, 'apoyo' => $s['apoyo'], 'accesos' => $s['accesos'],
                'con_registro' => $conRegistro, 'futura' => $desde > self::hoy(), 'turnos' => $s['turnos'] ?? null, 'dias' => $s['dias'], 'bancos' => self::bancos(), 'bancos_clabe' => (object)RegistroAvba::BANCOS];
    }

    /* ── El reporte semanal en Excel (ASIS_PAGOS_EXCEL) ────────────────────────────
       Pedido del usuario: «necesito poder descargar un reporte semanal de las asistencias de las personas y el monto que hay que
       pagarle, tanto turno de día como turno de noche». Lo mismo que se ve en la pestaña Pagos (el mismo cálculo: semana()) con la
       asistencia de cada día: una hoja «Resumen» (cada turno con sus personas, días laborados, total, pagado y por pagar) y una hoja
       por turno —«Turno de día», «Turno de noche» y, si hay, «Sin turno asignado» y «Un solo turno» (cuidado 37); en la planta sin
       turnos, una sola hoja «Semana»—, cada persona con sus 7 días (A, F, SE o en blanco), su desglose, el total, si ya se pagó y sus
       datos de pago (banco, últimos 4 números y titular: nunca la CLABE completa), con un renglón de totales. Con «puesto» (la pestaña
       de ese puesto en Pagos; pedido del usuario: separar supervisores, paramédicos, control de acceso y demás puestos), sólo la gente de
       ese puesto, con sus hojas por turno; el título lo dice («· Sólo Supervisores de seguridad») y responde «puesto». */
    private const GRUPOS = ['D' => 'Turno de día', 'N' => 'Turno de noche', 'S' => 'Sin turno asignado', 'U' => 'Un solo turno'];

    public function excel(array $p, array $usr): array {
        $s = $this->semana($p, $usr);
        if (($s['status'] ?? '') !== 'success') return $s;
        if ($s['futura']) return self::error('Esa semana todavía no empieza: no hay nada que reportar.');
        // Sólo un puesto (la pestaña de ese puesto en Pagos): «puesto» con su nombre o su clave; «-», quien no tiene puesto
        $soloPuesto = null;
        if (trim((string)($p['puesto'] ?? '')) !== '') {
            $kp = (string)$p['puesto'] === '-' ? '' : self::clavePuesto((string)$p['puesto']);
            $s['personas'] = array_values(array_filter($s['personas'], fn($x) => $x['puesto_clave'] === $kp));
            if (!$s['personas']) return self::error('Nadie de ese puesto en esta semana: no hay nada que reportar.');
            $soloPuesto = $kp === '' ? 'Sin puesto' : self::tituloPuesto($kp);
            foreach ($s['puestos'] as $x) if ($x['clave'] === $kp) $soloPuesto = $x['titulo'];
        }
        $conTurno = !empty($s['turnos']);
        // La columna Planta, sólo si el reporte junta gente de varias plantas
        $todas = (int)$s['planta_id'] === 0 && count(array_unique(array_column($s['personas'], 'planta'))) > 1;
        $titulo = ['Reporte semanal de asistencias y pagos · Semana del ' . self::fechaTexto($s['desde']) . ' al ' . self::fechaTexto($s['hasta']) . ' (de domingo a sábado)' . Planta::enTitulo()
                   . ($soloPuesto !== null ? ' · Sólo ' . $soloPuesto : ''),
                   $s['planta'] . ' · A = asistió · F = falta · SE = sin entrada (no pasó su credencial por la caseta) · en blanco: sin marcar'
                   . ($s['accesos'] ? '' : ' · ATENCIÓN: no se pudo leer el control de accesos; sólo cuentan las marcas hechas a mano'),
                   'Total a pagar = días laborados × sueldo por día (el de su puesto o el suyo) + apoyo a foráneos + bonos − descuentos − Infonavit − otro descuento',
                   'Generado el ' . date('d/m/Y H:i', ControlAccesos::ahora()) . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '')];
        // Cada persona en su grupo (con turnos: D, N, S, U; sin turnos: todos en uno)
        $grupos = [];
        foreach ($s['personas'] as $x) {
            $g = !$conTurno ? '' : (empty($x['con_turno']) ? 'U' : ((string)$x['turno'] !== '' ? (string)$x['turno'] : 'S'));
            $grupos[$g][] = $x;
        }
        $orden = $conTurno ? array_values(array_filter(array_keys(self::GRUPOS), fn($g) => isset($grupos[$g]))) : [''];
        $estado = function (array $x) {
            if (!$x['pago']) return $x['total'] > 0 ? 'POR PAGAR' : 'NADA QUE PAGAR';
            $ojo = array_filter([!empty($x['pago']['cambio']) ? 'cambió el cálculo' : '', $x['pago']['con_comprobante'] ? '' : 'sin comprobante']);
            return 'PAGADO' . ($ojo ? ' (' . implode(', ', $ojo) . ')' : '');
        };
        // El resumen
        $suma = fn(array $l, string $k) => array_sum(array_map(fn($x) => (float)$x[$k], $l));
        $res = [];
        $tot = ['personas' => 0, 'dias' => 0, 'faltas' => 0, 'total' => 0.0, 'pagado' => 0.0, 'pagados' => 0, 'por_pagar' => 0.0, 'pendientes' => 0];
        foreach ($orden as $g) {
            $l = $grupos[$g] ?? [];
            $pagados = array_filter($l, fn($x) => $x['pago']);
            $pend = array_filter($l, fn($x) => !$x['pago'] && $x['total'] > 0);
            $f = ['personas' => count($l), 'dias' => (int)$suma($l, 'dias'), 'faltas' => (int)$suma($l, 'faltas'), 'total' => round($suma($l, 'total'), 2),
                  'pagado' => round(array_sum(array_map(fn($x) => (float)$x['pago']['monto'], $pagados)), 2), 'pagados' => count($pagados),
                  'por_pagar' => round($suma($pend, 'total'), 2), 'pendientes' => count($pend)];
            foreach ($f as $k => $v) $tot[$k] += $v;
            $res[] = [$g === '' ? 'Todos' : self::GRUPOS[$g], $f['personas'], $f['dias'], $f['faltas'], $f['total'], $f['pagado'], $f['pagados'], $f['por_pagar'], $f['pendientes']];
        }
        if (count($orden) > 1) $res[] = [['v' => 'TOTAL', 'tipo' => 'texto'], $tot['personas'], $tot['dias'], $tot['faltas'], round($tot['total'], 2), round($tot['pagado'], 2), $tot['pagados'], round($tot['por_pagar'], 2), $tot['pendientes']];
        $x = new XlsxSimple();
        $x->hoja('Resumen', [$conTurno ? 'Turno' : 'Personal', 'Personas', 'Días laborados', 'Faltas', 'Total a pagar ($)', 'Pagado ($)', 'Personas pagadas', 'Por pagar ($)', 'Personas por pagar'],
                 $res, [22, 10, 14, 9, 17, 14, 15, 15, 17], ['texto', 'entero', 'entero', 'entero', 'pesos', 'pesos', 'entero', 'pesos', 'entero'], $titulo);
        // Una hoja por turno
        $dias = array_map(fn($d) => $d['nombre'], $s['dias']);
        $fechas = array_map(fn($d) => $d['fecha'], $s['dias']);
        $cab = array_merge(['N.º', 'Nombre', 'Puesto'], $todas ? ['Planta'] : [], $dias,
                           ['Días laborados', 'Faltas', 'Sin marcar o sin entrada', 'Sueldo por día ($)', 'Sueldo ($)', 'Apoyo ($)', 'Bonos ($)', 'Descuentos ($)', 'Concepto',
                            'Infonavit ($)', 'Otro descuento ($)', 'Total a pagar ($)', 'Estado', 'Pagado ($)', 'Fecha de pago', 'Referencia', 'Banco', 'Cuenta', 'Titular', 'Avisos']);
        $anchos = array_merge([9, 36, 24], $todas ? [20] : [], array_fill(0, count($dias), 8),
                              [14, 8, 14, 15, 13, 12, 12, 14, 30, 13, 15, 16, 22, 13, 13, 18, 16, 11, 34, 70]);
        $tipos = array_merge(['texto', 'texto', 'texto'], $todas ? ['texto'] : [], array_fill(0, count($dias), 'texto'),
                             ['entero', 'entero', 'entero', 'pesos', 'pesos', 'pesos', 'pesos', 'pesos', 'texto', 'pesos', 'pesos', 'pesos', 'texto', 'pesos', 'fecha', 'texto', 'texto', 'texto', 'texto', 'texto']);
        foreach ($orden as $g) {
            $l = $grupos[$g] ?? [];
            $ren = [];
            foreach ($l as $p) {
                $m = (array)$p['marcas'];
                $cta = $p['cuenta'];
                $otro = $p['otro'] > 0 || $p['otro_concepto'] !== '' ? $p['otro'] : null;
                $ren[] = array_merge([$p['numero'], $p['nombre'] . ($p['activo'] ? '' : ' (BAJA)'), $p['puesto']], $todas ? [$p['planta']] : [],
                                     array_map(fn($f) => (string)($m[$f] ?? ''), $fechas),
                                     [$p['dias'], $p['faltas'], $p['pendientes_dias'], $p['sueldo_dia'], $p['sueldo'], $p['apoyo'] ?: null, $p['bonos'] ?: null, $p['descuentos'] ?: null,
                                      $p['concepto'], $p['infonavit'] ?: null, $otro, $p['total'], $estado($p),
                                      $p['pago'] ? $p['pago']['monto'] : null, $p['pago'] ? $p['pago']['fecha'] : '', $p['pago'] ? $p['pago']['referencia'] : '',
                                      $cta ? (string)$cta['banco'] : 'SIN DATOS DE PAGO', $cta && $cta['fin'] !== '' ? $cta['tipo_texto'] . ' ···· ' . $cta['fin'] : '',
                                      $cta ? (string)$cta['titular'] . (!empty($cta['titular_distinto']) ? ' (a nombre de otra persona)' : '') : '',
                                      implode(' · ', $p['avisos'])]);
            }
            // El renglón de los totales de la hoja
            $ren[] = array_merge(['', ['v' => 'TOTAL (' . count($l) . ($l && count($l) === 1 ? ' persona)' : ' personas)'), 'tipo' => 'texto'], ''], $todas ? [''] : [], array_fill(0, count($dias), ''),
                                 [(int)$suma($l, 'dias'), (int)$suma($l, 'faltas'), (int)$suma($l, 'pendientes_dias'), null, round($suma($l, 'sueldo'), 2), round($suma($l, 'apoyo'), 2),
                                  round($suma($l, 'bonos'), 2), round($suma($l, 'descuentos'), 2), '', round($suma($l, 'infonavit'), 2), round($suma($l, 'otro'), 2), round($suma($l, 'total'), 2),
                                  '', round(array_sum(array_map(fn($p) => $p['pago'] ? (float)$p['pago']['monto'] : 0, $l)), 2), '', '', '', '', '', '']);
            $x->hoja($g === '' ? 'Semana' : self::GRUPOS[$g], $cab, $ren, $anchos, $tipos, $titulo, ['columnas_fijas' => 2]);
        }
        $archivo = 'ASISTENCIA_PAGOS_' . $s['desde'] . '_' . bin2hex(random_bytes(6)) . '.xlsx';
        if (!$x->guardar(Tablero::carpetaReportes() . $archivo)) return self::error('No se pudo guardar el Excel en el servidor.');
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=asistencia&f=' . rawurlencode($archivo),
                'hojas' => array_map(fn($g) => $g === '' ? 'Semana' : self::GRUPOS[$g], $orden), 'personas' => count($s['personas']), 'puesto' => $soloPuesto];
    }

    /* ── Registrar y quitar un pago ─────────────────────────────────────────────── */

    /** El comprobante: PDF o foto (JPG, PNG o WEBP), hasta 10 MB. [tipo, ''] o ['', el mensaje del error]. */
    private static function revisarComprobante(array $a): array {
        $err = (int)($a['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_NO_FILE) return ['', 'Adjunta el comprobante del pago (PDF o foto).'];
        if (in_array($err, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || (int)($a['size'] ?? 0) > self::MAX_COMPROBANTE)
            return ['', 'El comprobante pesa demasiado (máximo 10 MB).'];
        if ($err !== UPLOAD_ERR_OK || empty($a['tmp_name']) || !is_file($a['tmp_name'])) return ['', 'No llegó completo el comprobante: vuelve a intentarlo.'];
        $ini = (string)@file_get_contents($a['tmp_name'], false, null, 0, 1024);
        if (strpos($ini, '%PDF-') !== false) return ['pdf', ''];
        $info = @getimagesize($a['tmp_name']);
        $tipos = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
        if ($info && isset($tipos[$info[2]])) return [$tipos[$info[2]], ''];
        return ['', 'El comprobante tiene que ser un PDF o una foto (JPG, PNG o WEBP).'];
    }

    /**
     * ASIS_PAGO_REGISTRAR (POST multipart) {semana, colaborador_id, monto (en blanco: el total calculado), fecha (en blanco: hoy),
     * referencia} con el archivo «comprobante», o con sin_comprobante = 1 para marcarlo pagado sin él (pedido del usuario, 26/12/2026: «que en la
     * plataforma se pueda poner como pagado sin subir el comprobante también»); se adjunta después con ASIS_PAGO_COMPROBANTE. Sin archivo y sin esa
     * marca no se registra: así, un archivo que no llegó no pasa por «sin comprobante». Un pago vigente por persona y semana.
     */
    public function registrar(array $p, array $archivo, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $semana = self::semanaDe($p['semana'] ?? null);
        $hoy = self::hoy();
        if ($semana > $hoy) return self::error('Esa semana todavía no empieza.');
        $cid = (int)($p['colaborador_id'] ?? 0);
        $calc = $this->semana(['desde' => $semana], $usr);
        if (($calc['status'] ?? '') !== 'success') return $calc;
        $fila = null;
        foreach ($calc['personas'] as $x) if ($x['id'] === $cid) $fila = $x;
        if (!$fila) return self::error('Esa persona no está en la nómina de esa semana.');
        if ($fila['pago']) return self::error($fila['nombre'] . ' ya tiene un pago registrado en esta semana (' . self::pesos($fila['pago']['monto'])
                                              . '): si quieres cambiarlo, quítalo primero.');
        $m = self::monto($p['monto'] ?? '');
        if ($m === '') $m = $fila['total'];
        if ($m === null || $m <= 0 || $m > self::MAX_PAGO) return self::error('Escribe lo que le pagaste en pesos (por ejemplo 3150.50).');
        $fecha = trim((string)($p['fecha'] ?? ''));
        if ($fecha === '') $fecha = $hoy;
        if (!self::fechaValida($fecha) || $fecha > $hoy) return self::error('La fecha del pago no puede ser después de hoy.');
        $sin = !empty($p['sin_comprobante']) && (int)($archivo['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE;
        $c = $sin ? ['ruta' => '', 'original' => '', 'tipo' => ''] : self::guardarComprobante($archivo, $semana, $cid);
        if (isset($c['mal'])) return self::error($c['mal']);

        $detalle = ['dias' => $fila['dias'], 'sueldo_dia' => $fila['sueldo_dia'], 'sueldo_de' => $fila['sueldo_de'], 'sueldo' => $fila['sueldo'],
                    'apoyo' => $fila['apoyo'], 'bonos' => $fila['bonos'], 'descuentos' => $fila['descuentos'], 'concepto' => $fila['concepto'],
                    'infonavit' => $fila['infonavit'], 'otro' => $fila['otro'], 'otro_concepto' => $fila['otro_concepto'], 'total' => $fila['total'],
                    'cuenta' => $fila['cuenta'] ? ['tipo' => $fila['cuenta']['tipo'], 'banco' => $fila['cuenta']['banco'], 'clabe_fin' => $fila['cuenta']['clabe_fin'], 'titular' => $fila['cuenta']['titular']] : null];
        try {
            $this->pdo->prepare("INSERT INTO asis_pagos (semana, colaborador_id, vigente, monto, calculado, detalle, fecha_pago, referencia, comprobante, comprobante_nombre,
                                 comprobante_tipo, registrado, usuario, usuario_nombre) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                      ->execute([$semana, $cid, $m, $fila['total'], json_encode($detalle, JSON_UNESCAPED_UNICODE), $fecha, textoLibre($p['referencia'] ?? '', 150),
                                 $c['ruta'], $c['original'], $c['tipo'], self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? '')]);
        } catch (\PDOException $e) {
            if ($c['ruta'] !== '') @unlink(ControlAccesos::carpeta() . $c['ruta']);
            if ($e->getCode() === '23000') return self::error($fila['nombre'] . ' ya tiene un pago registrado en esta semana: si quieres cambiarlo, quítalo primero.');
            throw $e;
        }
        return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(),
                'message' => 'Pago de ' . self::pesos((float)$m) . ' a ' . $fila['nombre'] . ' registrado ' . ($sin ? 'sin comprobante' : 'con su comprobante') . ' (semana del ' . self::fechaTexto($semana) . ').'
                             . (abs($m - $fila['total']) > 0.004 ? ' Ojo: el cálculo da ' . self::pesos($fila['total']) . '.' : '')];
    }

    /** Guarda el archivo en uploads/accesos/pagos/AAAA/MM/ (cerrada al acceso directo). ['ruta', 'original', 'tipo'] o ['mal' => el mensaje]. */
    private static function guardarComprobante(array $archivo, string $semana, int $cid): array {
        [$tipo, $mal] = self::revisarComprobante($archivo);
        if ($mal !== '') return ['mal' => $mal];
        ControlAccesos::protegerCarpeta();
        $hoy = self::hoy();
        $sub = self::CARPETA . '/' . substr($hoy, 0, 4) . '/' . substr($hoy, 5, 2) . '/';
        $dir = ControlAccesos::carpeta() . $sub;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return ['mal' => 'No se pudo guardar el comprobante en el servidor.'];
        $nombre = $semana . '_' . $cid . '_' . bin2hex(random_bytes(8)) . '.' . $tipo;
        if (!@move_uploaded_file($archivo['tmp_name'], $dir . $nombre) && !@copy($archivo['tmp_name'], $dir . $nombre))
            return ['mal' => 'No se pudo guardar el comprobante en el servidor.'];
        $original = mb_substr((string)preg_replace('/[^\w.\- áéíóúÁÉÍÓÚñÑ()]/u', '_', basename((string)($archivo['name'] ?? ''))), 0, 200);
        return ['ruta' => $sub . $nombre, 'original' => $original, 'tipo' => $tipo];
    }

    /** ASIS_PAGO_COMPROBANTE (POST multipart) {id} con el archivo «comprobante»: se lo adjunta a un pago que se marcó sin él (el que ya tiene no se cambia). */
    public function adjuntar(array $p, array $archivo, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $st = $this->pdo->prepare("SELECT p.id, p.semana, p.colaborador_id, p.comprobante, c.nombre FROM asis_pagos p LEFT JOIN asis_colaboradores c ON c.id = p.colaborador_id WHERE p.id = ? AND p.vigente = 1");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return self::error('Ese pago ya no está registrado (¿ya se quitó?).');
        $ya = 'Ese pago ya tiene su comprobante: si es otro, quita el pago y regístralo de nuevo.';
        if ((string)$f['comprobante'] !== '') return self::error($ya);
        $c = self::guardarComprobante($archivo, (string)$f['semana'], (int)$f['colaborador_id']);
        if (isset($c['mal'])) return self::error($c['mal']);
        $up = $this->pdo->prepare("UPDATE asis_pagos SET comprobante = ?, comprobante_nombre = ?, comprobante_tipo = ? WHERE id = ? AND vigente = 1 AND comprobante = ''");
        $up->execute([$c['ruta'], $c['original'], $c['tipo'], (int)$f['id']]);
        if (!$up->rowCount()) { @unlink(ControlAccesos::carpeta() . $c['ruta']); return self::error($ya); }      // (otra pantalla lo adjuntó un instante antes)
        return ['status' => 'success', 'id' => (int)$f['id'], 'message' => 'Se adjuntó el comprobante del pago de ' . ($f['nombre'] ?? 'esa persona') . '.'];
    }

    /** ASIS_PAGO_QUITAR {id, motivo}: el pago deja de contar (queda en el historial con quién y por qué; su comprobante se queda). */
    public function quitar(array $p, array $usr): array {
        if (!Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        $id = (int)($p['id'] ?? 0);
        $st = $this->pdo->prepare("SELECT p.*, c.nombre FROM asis_pagos p LEFT JOIN asis_colaboradores c ON c.id = p.colaborador_id WHERE p.id = ? AND p.vigente = 1");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return self::error('Ese pago ya no está registrado (¿ya se quitó?).');
        $this->pdo->prepare("UPDATE asis_pagos SET vigente = NULL, quitado = ?, quitado_por = ?, quitado_motivo = ? WHERE id = ? AND vigente = 1")
                  ->execute([self::ahoraTexto(), (string)($usr['nombre'] ?? $usr['usuario'] ?? ''), textoLibre($p['motivo'] ?? '', 300), $id]);
        return ['status' => 'success', 'message' => 'Se quitó el pago de ' . self::pesos((float)$f['monto']) . ' a ' . ($f['nombre'] ?? 'esa persona')
                . ' (semana del ' . self::fechaTexto((string)$f['semana']) . '). Puedes registrarlo otra vez' . ((string)$f['comprobante'] !== '' ? ' con el comprobante correcto' : '') . '.'];
    }

    /** El comprobante de un pago (descargar.php): Nómina y Administración AVBA. [ruta absoluta, tipo, nombre] o null. */
    public static function rutaComprobante(PDO $pdo, int $id, array $usr): ?array {
        if (!Asistencia::puedeAdministrar($usr)) return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT comprobante, comprobante_tipo, semana, colaborador_id FROM asis_pagos WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        $rel = $f ? (string)$f['comprobante'] : '';
        if ($rel === '' || strpos($rel, '..') !== false || strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) !== 0) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        return is_file($abs) ? [$abs, (string)$f['comprobante_tipo'], 'COMPROBANTE_' . $f['semana'] . '_' . $f['colaborador_id'] . '.' . $f['comprobante_tipo']] : null;
    }
}
