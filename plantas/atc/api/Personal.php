<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Personal (la base de IDs y nombres) y permisos

   La base del personal: cada persona con el ID de su credencial (la llave; se
   compara sin ceros a la izquierda: 00287 = 287), su nombre completo, empresa
   y cargo. Se carga desde un Excel y se mantiene en personal.html
   (Administración AVBA y administrador de la planta: agregar, cambiar o
   quitar IDs).

   Al leer una credencial en la caseta:
     · si el ID está en la base, se guarda su nombre correcto (no el que leyó
       la cámara) y el guardia ve sus permisos;
     · si no está, se registra igual y se avisa («no está en la base»).

   Permisos especiales de un ID (personal_permisos): resguardo de herramienta,
   permiso de celular, de computadora u otro. Llevan la foto del pase o del
   resguardo y/o los datos del equipo, y una vigencia opcional. Los agrega
   Administración (personal.html) o el guardia en la caseta (con la foto del
   pase físico, también sin señal: va por la cola del teléfono). La próxima vez
   que se lee ese ID, la caseta muestra que tiene el permiso.

   El teléfono de la caseta guarda una copia de la base (PADRON_CAJA) para
   funcionar sin señal; ca_ajustes.padron_version le dice cuándo cambió.
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/lib/xlsx_lector.php';
require_once __DIR__ . '/lib/xlsx.php';
require_once __DIR__ . '/Planta.php';            // los IDs que pone la planta y el número de su carnet (CDU: «AVBA-0001»)
require_once __DIR__ . '/Requisitos.php';        // requisitos de ingreso de cada persona (inducción, examen médico, cursos)
require_once __DIR__ . '/HistorialCeldas.php';   // (CDU) el historial de cada celda: una copia atrasada del Excel no regresa lo más nuevo

class Personal {
    private PDO $pdo;

    public const TIPOS = [
        'HERRAMIENTA' => 'Herramienta o material',          // lo que trae o saca: una manguera, un taladro… (antes «Resguardo de herramienta»)
        'CELULAR'     => 'Permiso de celular',
        'COMPUTADORA' => 'Permiso de computadora o tablet',
        'RADIO'       => 'Permiso de radio',                  // radio portátil (walkie-talkie)
        'OTRO'        => 'Otro permiso',
    ];
    /** Tipos de permiso que sólo existen en la planta que los pide (regla tarjeta.permisosExtra de api/plantas/<clave>.json;
        CDU: MOCHILA, pedido del usuario: «Hay que agregar permiso de mochila»). En ATC no existen y su lista no cambia. */
    public const TIPOS_DE_PLANTA = [
        'MOCHILA'     => 'Permiso de mochila',
    ];
    /** Los tipos de permiso de esta planta, en orden (los de la planta antes de «Otro»). */
    public static function tipos(): array {
        $extra = (Planta::datos()['tarjeta'] ?? [])['permisosExtra'] ?? [];
        $extra = is_array($extra) ? array_map(fn($x) => strtoupper(trim((string)$x)), $extra) : [];
        $propios = array_intersect_key(self::TIPOS_DE_PLANTA, array_flip($extra));
        if (!$propios) return self::TIPOS;
        $sinOtro = self::TIPOS; unset($sinOtro['OTRO']);
        return $sinOtro + $propios + ['OTRO' => self::TIPOS['OTRO']];
    }
    /** Un Excel de varias hojas (CDU): mientras se revisa, el renglón de la hoja k es k × HOJA_RENGLONES + su renglón de Excel
        (más que el último renglón de Excel, 1 048 576); al responder se separa en «hoja» y «renglón». */
    private const HOJA_RENGLONES = 10000000;
    /** (CDU, IDs fijos) Con tantos renglones con una persona en un carnet que no es el suyo, la hoja parece ordenada (importar). */
    public const REORDEN_MIN = 5;
    /** (CDU, varias hojas) Dos hojas con al menos tantas personas iguales (mismo carnet y nombre), y el 80 % de la más chica: una se copió
        encima de la otra (hojasIguales). */
    public const HOJA_COPIA_MIN = 10;
    /** (CDU) «Reemplazar la base con este Excel»: cuántas personas pueden salir de la base de una vez (o el 25 % de la base, si es más). */
    public const REEMPLAZO_MAX = 60;
    /** Quien agregó un permiso lo puede quitar en este tiempo (como los registros). */
    private const HORAS_PARA_QUITAR = 18;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        self::asegurarTablas($pdo);
    }

    /** Administración AVBA y el administrador de la planta manejan la base y los permisos. */
    public static function puedeAdministrar(?array $usr): bool {
        return ControlAccesos::esGestor($usr);
    }

    /** Quién sube el Excel de la base del personal («Cargar Excel» y el enlace de SharePoint): Administración AVBA, el administrador
     *  de la planta y, en la planta que tiene ese perfil (CDU), el auxiliar (cargar-base.html), que sólo hace eso. */
    public static function puedeCargar(?array $usr): bool {
        if (self::puedeAdministrar($usr)) return true;
        if (!ControlAccesos::esAuxiliar($usr)) return false;
        if (!class_exists('Auth')) require_once __DIR__ . '/Auth.php';
        return Auth::perfilDisponible('AUXILIAR');
    }

    /* El auxiliar (CDU) también da permisos de DISPOSITIVOS ELECTRÓNICOS (pedido del usuario, 16/12/2026: «el perfil de auxiliar deberá
       poder asignar permisos de dispositivos electrónicos»): celular, computadora o tablet, radio y otro dispositivo electrónico, uno por
       uno (cargar-base.html: buscar a la persona por su carnet o su nombre) o con «Cargar permisos» (la lista de Excel). Las herramientas,
       el material y la mochila siguen con la caseta y el administrador de la planta. Sólo a quien está en la base del personal; quita los
       suyos en sus primeras horas (como cualquiera: filaPermiso) y no cambia vigencias. */
    public const TIPOS_AUXILIAR = ['CELULAR', 'COMPUTADORA', 'RADIO', 'OTRO'];
    public static function auxiliarPermisos(?array $usr): bool {
        return ControlAccesos::esAuxiliar($usr) && self::puedeCargar($usr);
    }
    /** ¿Este permiso NO lo da el auxiliar (o la cuenta de permisos de dispositivos: $quien «Esta cuenta»)? Responde por qué (o '' si sí
     *  lo da). Un «Otro» que dice herramienta, material o mochila tampoco («llave USB», «cargador de celular»: sí, son electrónicos). */
    public static function fueraDeAuxiliar(array $tipos, string $detalle, string $quien = 'El auxiliar'): string {
        if (array_diff($tipos, self::TIPOS_AUXILIAR)) {
            return $quien . ' sólo da permisos de dispositivos electrónicos (celular, computadora o tablet, radio u otro dispositivo electrónico). '
                 . 'Los de herramienta o material' . (isset(self::tipos()['MOCHILA']) ? ' y los de mochila' : '') . ' los da la caseta o el administrador de la planta.';
        }
        if (in_array('OTRO', $tipos, true) && in_array(self::tipoDeEquipo($detalle), ['HERRAMIENTA', 'MOCHILA'], true) && !self::esElectronico($detalle)) {
            return '«' . mb_substr(trim($detalle), 0, 60) . '» parece herramienta, material o una mochila: ' . mb_strtolower(mb_substr($quien, 0, 1)) . mb_substr($quien, 1)
                 . ' sólo da permisos de dispositivos electrónicos.';
        }
        return '';
    }

    /* PERMISOS DE DISPOSITIVOS ELECTRÓNICOS (perfil DISPOSITIVOS, en las dos plantas; dispositivos.html). Pedido del usuario (17/12/2026):
       «Necesito crear otro tipo de usuario para ATC. Esta persona solo podrá dar de alta o de baja dispositivos electrónicos. Realizar una
       búsqueda. Y de ahí asignar los permisos o quitarlos». Como el auxiliar, sólo los electrónicos (TIPOS_AUXILIAR, fueraDeAuxiliar), pero
       es quien los administra: quita CUALQUIER permiso de un dispositivo electrónico (no sólo los suyos; queda en el historial con quién lo
       quitó), ve las fotos de los permisos (descargar.php) y, en la planta donde el ID es el de la credencial del cliente (ATC: sin IDs
       automáticos), también le da un permiso a un ID que no está en la base (como la caseta y Personal y permisos: cuidado 8). No cambia
       vigencias ni carga la lista de Excel (api/index.php no se lo deja). */
    public static function dispositivosPermisos(?array $usr): bool {
        return ControlAccesos::esDispositivos($usr);
    }
    /** ¿Un permiso (sus tipos, lo que dice y quién lo dio) es de un dispositivo electrónico? Lo que quita la cuenta de permisos de
     *  dispositivos: celular, computadora o tablet y radio; un «Otro», sólo si lo dice (esElectronico, o su texto es de un celular, una
     *  computadora o un radio) o lo dio quien sólo da dispositivos electrónicos (esa cuenta o el auxiliar). Un «Otro» que no se sabe qué
     *  es («PINZAS DE PRESIÓN», «CASCO»), no: lo quita la caseta o el administrador de la planta. */
    public static function esPermisoElectronico(array $tipos, string $detalle, string $origen = ''): bool {
        if (!$tipos || self::fueraDeAuxiliar($tipos, $detalle) !== '') return false;
        if (!in_array('OTRO', $tipos, true)) return true;
        return in_array($origen, ['dispositivos', 'auxiliar'], true) || self::esElectronico($detalle)
            || in_array(self::tipoDeEquipo($detalle), ['CELULAR', 'COMPUTADORA', 'RADIO'], true);
    }
    /** (ATC) ¿Es un ID de credencial que se puede escribir sin que esté en la base? Sólo números (hasta 12) y no todos ceros: lo
     *  mismo que acepta Personal y permisos («Ver o agregar permisos del ID …»). */
    private static function idDeCredencial(string $id): bool {
        return (bool)preg_match('/^\d{1,12}$/', $id) && (bool)preg_match('/[1-9]/', $id);
    }

    /* ── Tablas ──────────────────────────────────────────────────────────── */
    public static function asegurarTablas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               clave           VARCHAR(32)  NOT NULL,
               codigo          VARCHAR(32)  NOT NULL,
               nombre          VARCHAR(150) NOT NULL,
               empresa         VARCHAR(150) NOT NULL DEFAULT '',
               cargo           VARCHAR(150) NOT NULL DEFAULT '',
               creado          DATETIME     NOT NULL,
               actualizado     DATETIME     NOT NULL,
               actualizado_por VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_clave (clave),
               KEY idx_nombre (nombre)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_permisos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               clave          VARCHAR(32)  NOT NULL,
               tipos          VARCHAR(80)  NOT NULL,
               detalle        VARCHAR(500) NOT NULL DEFAULT '',
               vigencia       DATE         NULL,
               foto           VARCHAR(255) NOT NULL DEFAULT '',
               foto_mini      VARCHAR(255) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT 'admin',
               creado         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               activo         TINYINT(1)   NOT NULL DEFAULT 1,
               actualizado    DATETIME     NOT NULL,
               quitado_por    VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_clave (clave, activo)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // La foto del EQUIPO de un permiso (la herramienta, el celular, la computadora…), aparte de la del pase (que va en
        // personal_permisos.foto): tabla propia porque el hosting no permite ALTER. clase E = el equipo.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_permisos_fotos (
               id         INT AUTO_INCREMENT PRIMARY KEY,
               permiso_id INT          NOT NULL,
               clase      CHAR(1)      NOT NULL,
               foto       VARCHAR(255) NOT NULL DEFAULT '',
               foto_mini  VARCHAR(255) NOT NULL DEFAULT '',
               creado     DATETIME     NOT NULL,
               UNIQUE KEY uk_permiso (permiso_id, clase)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // Cada cambio de la vigencia de un permiso (regla permisosEditables: ATC y CDU), con quién y cuándo: el historial que dice
        // «Vigencia cambiada por …» (permisoVigencia). Tabla propia: el hosting no permite ALTER.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_permisos_cambios (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               permiso_id     INT          NOT NULL,
               antes          DATE         NULL,
               ahora          DATE         NULL,
               cuando         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               rol            VARCHAR(20)  NOT NULL DEFAULT '',
               KEY idx_permiso (permiso_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS ca_ajustes (
               clave       VARCHAR(50)  NOT NULL PRIMARY KEY,
               valor       VARCHAR(255) NOT NULL DEFAULT '',
               actualizado DATETIME     NOT NULL
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    /** Cada cambio en la base o en los permisos sube la versión: la caseta sabe que debe actualizar su copia. */
    /** Marca que cambió la base (personas) o sólo los permisos: los teléfonos bajan sólo lo que cambió. */
    private function tocarVersion(string $que = 'padron_version'): void {
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, '1', NOW())
                             ON DUPLICATE KEY UPDATE valor = CAST(valor AS UNSIGNED) + 1, actualizado = NOW()")->execute([$que]);
        self::$nombres = [];
    }
    /** La versión de la copia del teléfono: «personas.permisos» (p. ej. «12.40»). */
    public static function versionActual(PDO $pdo): string {
        $v = ['padron_version' => '0', 'permisos_version' => '0'];
        try {
            foreach ($pdo->query("SELECT clave, valor FROM ca_ajustes WHERE clave IN ('padron_version', 'permisos_version')")->fetchAll(PDO::FETCH_KEY_PAIR) as $k => $x) $v[$k] = (string)$x;
        } catch (\Throwable $e) { }
        return $v['padron_version'] . '.' . $v['permisos_version'];
    }
    private function version(): string { return self::versionActual($this->pdo); }

    /* ── Utilidades ──────────────────────────────────────────────────────── */
    /** El ID como se escribe: mayúsculas, números, letras y guion. El número del carnet de ingreso con sus letras
     *  («AVBA-0001», regla tarjeta.qr.carnet de la planta: CDU) es su número: «0001». */
    public static function limpiarId($v): string {
        $id = strtoupper(substr((string)preg_replace('/[^0-9A-Za-z-]/', '', trim((string)$v)), 0, 32));
        $c = Planta::carnet();
        if ($c && strncmp($id, $c['prefijo'], strlen($c['prefijo'])) === 0 && preg_match('/^' . $c['prefijo'] . '-?([0-9]{1,9})$/', $id, $m)) return $m[1];
        return $id;
    }
    /** Cómo se muestra el ID: un número corto lleva ceros a la izquierda hasta 5 dígitos (como en la credencial). */
    public static function idMostrado(string $id): string {
        return ctype_digit($id) && strlen($id) < 5 ? str_pad($id, 5, '0', STR_PAD_LEFT) : $id;
    }

    /* ── IDs que pone el sistema (la planta que controla sus credenciales: CDU; Planta::ids) ──────────────
       Siempre 5 números (10001, 10002…), en orden y sin repetir nunca uno: el siguiente va después del más alto de la base
       y del último que el sistema puso (ca_ajustes.ids_ultimo), así el de alguien a quien se quitó de la base no se le da
       a otra persona (sus entradas y salidas siguen con él). Quien pone IDs toma un candado (GET_LOCK): dos cargas a la vez
       no ponen el mismo. */
    public const ID_MAXIMO = 99999;
    /** El ID más alto que pone el sistema: ID_MAXIMO o, con los QR propios del personal de AVBA (ids.propios: CDU), el de antes de
     *  su primer número (así el siguiente ID del sistema nunca se mete en los suyos). */
    public static function idTope(): int {
        $p = Planta::ids()['propios'];
        return $p ? $p['desde'] - 1 : self::ID_MAXIMO;
    }
    /** La condición SQL que deja fuera los IDs del QR propio del personal de AVBA ('1' sin la regla). */
    private static function sinPropios(string $col = 'clave'): string {
        $p = Planta::ids()['propios'];
        return $p ? "NOT ($col REGEXP '^[0-9]{1,6}$' AND CAST($col AS UNSIGNED) BETWEEN " . (int)$p['desde'] . ' AND ' . (int)$p['hasta'] . ')' : '1';
    }
    public function siguienteId(): int {
        self::asegurarTablas($this->pdo);
        $max = (int)$this->pdo->query("SELECT COALESCE(MAX(CAST(clave AS UNSIGNED)), 0) FROM personal WHERE clave REGEXP '^[0-9]{1,9}$' AND " . self::sinPropios())->fetchColumn();
        $ult = (int)($this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'ids_ultimo'")->fetchColumn() ?: 0);
        if (Planta::ids()['propios'] && $ult > self::idTope()) $ult = 0;
        return max(Planta::ids()['desde'], $max + 1, $ult + 1);
    }

    /* ── El QR PROPIO del personal de AVBA (ids.propios: CDU; Asistencia::darQrPropio) ──────────────────────────────────────
       Pedido del usuario: «que se pueda dar de alta al personal únicamente de AVBA. Se le asigne un QR automáticamente y funcione
       para ingresos y egresos, que sea independiente a lo de la base». Cada colaborador de la asistencia recibe un ID del 90001 en
       adelante y queda en la tabla de la base del personal con ese ID (así la caseta, Buscar persona, la consulta en línea, los
       permisos, su fotografía y el tablero lo conocen como a cualquiera), pero es SUYO: la carga del Excel del cliente no lo toca
       (importar lo deja fuera) y en Personal y permisos no se cambia ni se quita (guardar, eliminar); su nombre y su puesto son los
       del colaborador. Un ID nunca se repite (ca_ajustes.ids_propios_ultimo), aunque se dé de baja a la persona. */
    public function siguientePropio(): int {
        $p = Planta::ids()['propios'];
        if (!$p) return 0;
        self::asegurarTablas($this->pdo);
        $max = (int)$this->pdo->query("SELECT COALESCE(MAX(CAST(clave AS UNSIGNED)), 0) FROM personal WHERE clave REGEXP '^[0-9]{1,6}$'
                                         AND CAST(clave AS UNSIGNED) BETWEEN " . (int)$p['desde'] . ' AND ' . (int)$p['hasta'])->fetchColumn();
        $ult = (int)($this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'ids_propios_ultimo'")->fetchColumn() ?: 0);
        return max($p['desde'], $max + 1, $ult + 1);
    }
    /** Da de alta a alguien del personal de AVBA con su QR propio. ['codigo' => '90001'] o ['error' => …]. Con $clave (un QR propio
     *  que ya era suyo: se le había dado de baja), vuelve con ese mismo. */
    public function agregarPropio(string $nombre, string $empresa, string $cargo, string $quien, string $clave = ''): array {
        $p = Planta::ids()['propios'];
        if (!$p) return ['error' => 'En esta planta no hay QR propio del personal de AVBA.'];
        self::asegurarTablas($this->pdo);
        $candado = $this->candadoIds();
        if ($candado === '') return ['error' => 'En este momento se están poniendo otros IDs: inténtalo de nuevo.'];
        try {
            if ($clave !== '') {
                if (!Planta::idPropio($clave)) return ['error' => 'Ese no es un QR de AVBA.'];
                $st = $this->pdo->prepare("SELECT nombre FROM personal WHERE clave = ?");
                $st->execute([$clave]);
                if ($st->fetchColumn() !== false) return ['error' => 'El QR ' . $clave . ' ya está en la base.'];
                $n = (int)$clave;
            } else {
                $n = $this->siguientePropio();
                if ($n > $p['hasta']) return ['error' => 'Ya no quedan QR de AVBA libres.'];
            }
            $codigo = self::idMostrado((string)$n);
            $this->pdo->prepare("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)")
                      ->execute([ControlAccesos::claveId($codigo), $codigo, mb_substr(textoEstandar($nombre), 0, 150), mb_substr(textoEstandar($empresa), 0, 150),
                                 mb_substr(textoEstandar($cargo), 0, 150), mb_substr($quien, 0, 150)]);
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('ids_propios_ultimo', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = GREATEST(CAST(valor AS UNSIGNED), CAST(VALUES(valor) AS UNSIGNED)), actualizado = NOW()")
                      ->execute([(string)$n]);
            $this->tocarVersion();                 // las tabletas de la caseta lo conocen en menos de un minuto
            return ['codigo' => $codigo, 'clave' => ControlAccesos::claveId($codigo)];
        } catch (\Throwable $e) {
            error_log('[personal] QR propio: ' . $e->getMessage());
            return ['error' => 'No se pudo poner su QR: inténtalo de nuevo.'];
        } finally {
            $this->soltarCandado($candado);
        }
    }
    /** Aparta el siguiente QR propio sin darlo de alta todavía (el registro por enlace: api/RegistroAvba.php; no sirve en la caseta
     *  hasta que Nómina lo apruebe y agregarPropio lo pone en la base con esa misma clave). Nunca se le da a nadie más: queda anotado
     *  como el último (ids_propios_ultimo). ['codigo' => '90001', 'clave' => '90001'] o ['error' => …]. */
    public function reservarPropio(): array {
        $p = Planta::ids()['propios'];
        if (!$p) return ['error' => 'En esta planta no hay QR propio del personal de AVBA.'];
        self::asegurarTablas($this->pdo);
        $candado = $this->candadoIds();
        if ($candado === '') return ['error' => 'En este momento se están poniendo otros QR: inténtalo de nuevo.'];
        try {
            $n = $this->siguientePropio();
            if ($n > $p['hasta']) return ['error' => 'Ya no quedan QR de AVBA libres: avísale a Nómina de AVBA.'];
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('ids_propios_ultimo', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = GREATEST(CAST(valor AS UNSIGNED), CAST(VALUES(valor) AS UNSIGNED)), actualizado = NOW()")
                      ->execute([(string)$n]);
            $codigo = self::idMostrado((string)$n);
            return ['codigo' => $codigo, 'clave' => ControlAccesos::claveId($codigo)];
        } catch (\Throwable $e) {
            error_log('[personal] reservar QR propio: ' . $e->getMessage());
            return ['error' => 'No se pudo apartar el QR: inténtalo de nuevo.'];
        } finally {
            $this->soltarCandado($candado);
        }
    }
    /** Su nombre y su puesto cambiaron en la asistencia: en la base también (sólo un QR propio). Va dentro de la transacción de quien
     *  llama; la versión de la base sube con tocarPropios. */
    public static function actualizarPropio(PDO $pdo, string $clave, string $nombre, string $cargo): bool {
        if (!Planta::idPropio($clave)) return false;
        $st = $pdo->prepare("UPDATE personal SET nombre = ?, cargo = ?, actualizado = NOW() WHERE clave = ? AND (nombre <> ? OR cargo <> ?)");
        $n = mb_substr(textoEstandar($nombre), 0, 150); $c = mb_substr(textoEstandar($cargo), 0, 150);
        $st->execute([$n, $c, $clave, $n, $c]);
        return $st->rowCount() > 0;
    }
    /** Se le dio de baja: su QR propio sale de la base (la caseta dice «no está en la base»); sus permisos se quedan por si regresa
     *  (agregarPropio con su misma clave). Va dentro de la transacción de quien llama. */
    public static function quitarPropio(PDO $pdo, string $clave): bool {
        if (!Planta::idPropio($clave)) return false;
        $st = $pdo->prepare("DELETE FROM personal WHERE clave = ?");
        $st->execute([$clave]);
        return $st->rowCount() > 0;
    }
    public const TXT_PROPIO = 'Es personal de AVBA con su QR propio: su nombre y su puesto se cambian, y se le da de baja, en Control de asistencia → Colaboradores.';
    public const TXT_DOCUMENTAL = 'Ese carnet es del control documental: la persona se registra, se cambia y se da de baja en Control documental → Empresas (o en el portal de su empresa).';
    /** Sube la versión de la base (las tabletas bajan la copia): después de actualizarPropio, quitarPropio o de apagar los carnets. */
    public static function tocarPropios(PDO $pdo): void { (new self($pdo))->tocarVersion(); }
    /** Lo mismo, para la base que pone el control documental (Documental::sincronizar). */
    public static function tocarBase(PDO $pdo): void { (new self($pdo))->tocarVersion(); }
    private function anotarUltimoId(int $n): void {
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('ids_ultimo', ?, NOW())
                             ON DUPLICATE KEY UPDATE valor = GREATEST(CAST(valor AS UNSIGNED), CAST(VALUES(valor) AS UNSIGNED)), actualizado = NOW()")
            ->execute([(string)$n]);
    }
    /** El candado para poner IDs ('' si no se pudo tomar en 10 s). */
    private function candadoIds(): string {
        $nombre = 'ca_ids_' . substr(sha1((string)$this->pdo->query('SELECT DATABASE()')->fetchColumn()), 0, 16);
        return (int)$this->pdo->query("SELECT GET_LOCK(" . $this->pdo->quote($nombre) . ", 10)")->fetchColumn() === 1 ? $nombre : '';
    }
    private function soltarCandado(string $nombre): void {
        if ($nombre !== '') try { $this->pdo->query("SELECT RELEASE_LOCK(" . $this->pdo->quote($nombre) . ")"); } catch (\Throwable $e) {}
    }

    /**
     * Agrega a la base a personas nuevas con los siguientes IDs, en el orden dado y con el candado (nunca dos con el mismo):
     * la planta que pone sus IDs (CDU). Lo usa el control de asistencia para darle su credencial al personal de AVBA que no
     * la tiene (Asistencia::credencialesNuevas), que ya revisó los permisos y que nadie de la base se llame igual.
     * $alAgregar(int $i, string $clave) corre después de agregar a cada una (para ligarla); si falla, esa persona ya quedó en
     * la base con su ID y se detiene ahí. @param array $personas [['nombre' => …, 'empresa' => …, 'cargo' => …], …]
     * @return array ['codigos' => [i => '10006', …]] (las que quedaron) y, si algo falló, 'error'
     */
    public function agregarConIdsNuevos(array $personas, string $quien, ?callable $alAgregar = null): array {
        if (!Planta::ids()['automaticos']) return ['codigos' => [], 'error' => 'En esta planta el ID es el de la credencial del cliente: no lo pone el sistema.'];
        if (!$personas) return ['codigos' => []];
        self::asegurarTablas($this->pdo);
        $candado = $this->candadoIds();
        if ($candado === '') return ['codigos' => [], 'error' => 'En este momento se están poniendo otros IDs: inténtalo de nuevo.'];
        $codigos = [];
        try {
            $n = $this->siguienteId();
            if ($n + count($personas) - 1 > self::idTope()) return ['codigos' => [], 'error' => 'Ya no quedan IDs de 5 números libres.'];
            $ins = $this->pdo->prepare("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)");
            foreach (array_values($personas) as $i => $x) {
                $codigo = self::idMostrado((string)$n);
                $clave = ControlAccesos::claveId($codigo);
                $ins->execute([$clave, $codigo, mb_substr(textoEstandar((string)($x['nombre'] ?? '')), 0, 150), mb_substr(textoEstandar((string)($x['empresa'] ?? '')), 0, 150),
                               mb_substr(textoEstandar((string)($x['cargo'] ?? '')), 0, 150), mb_substr($quien, 0, 150)]);
                $this->anotarUltimoId($n);
                $codigos[$i] = $codigo;
                $n++;
                if ($alAgregar) $alAgregar($i, $clave);
            }
            return ['codigos' => $codigos];
        } catch (\Throwable $e) {
            error_log('[personal] IDs nuevos: ' . $e->getMessage());
            return ['codigos' => $codigos, 'error' => 'No se pudieron poner todos los IDs' . ($codigos ? ' (sí quedaron ' . count($codigos) . ')' : '') . ': inténtalo de nuevo.'];
        } finally {
            $this->soltarCandado($candado);
            if ($codigos) $this->tocarVersion();               // las tabletas de la caseta bajan a las personas nuevas en menos de un minuto
        }
    }

    /* ── Empresas (para filtrar las listas por empresa) ───────────────────── */
    /** La empresa para compararla: mayúsculas, sin acentos, sin puntos ni comas y con un solo espacio («S.A. de C.V.» = «SA DE CV»). */
    public static function claveEmpresa(string $e): string {
        $s = mb_strtoupper(trim($e), 'UTF-8');
        $s = strtr($s, ['Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ä' => 'A', 'Ã' => 'A', 'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
                        'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I', 'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Ö' => 'O', 'Õ' => 'O',
                        'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U', 'Ñ' => 'N', 'Ç' => 'C']);
        $s = preg_replace('/[.,]+/u', '', $s);
        return trim((string)preg_replace('/\s+/u', ' ', $s));
    }
    /** Lo que se pidió filtrar: '' (todas), '-' (sin empresa o no está en la base) o la clave de una empresa. */
    public static function filtroEmpresa(array $p): string {
        $e = trim((string)($p['empresa'] ?? ''));
        return $e === '' || $e === '-' ? $e : self::claveEmpresa(mb_substr($e, 0, 150));
    }
    /**
     * La empresa de cada ID de la base (clave del ID → clave de la empresa, '' si no tiene) y la lista de empresas
     * [{clave, nombre, personas}] en orden alfabético; el nombre es como más veces viene escrito en la base.
     * @return array{0:array<string,string>,1:array}
     */
    public static function empresas(PDO $pdo): array {
        $porId = []; $variantes = []; $cuantas = [];
        try {
            self::asegurarTablas($pdo);
            foreach ($pdo->query("SELECT clave, nombre, empresa FROM personal")->fetchAll(PDO::FETCH_NUM) as [$c, $n, $e]) {
                if (trim((string)$n) === '') continue;                    // como datosDeBase: sin nombre no está en la base
                $k = self::claveEmpresa((string)$e);
                $porId[(string)$c] = $k;
                if ($k === '') continue;
                $tal = trim((string)preg_replace('/\s+/u', ' ', (string)$e));
                $variantes[$k][$tal] = ($variantes[$k][$tal] ?? 0) + 1;
                $cuantas[$k] = ($cuantas[$k] ?? 0) + 1;
            }
        } catch (\Throwable $e) {
            error_log('[Personal] empresas: ' . $e->getMessage());
        }
        $lista = [];
        foreach ($variantes as $k => $v) {
            arsort($v);
            $lista[] = ['clave' => (string)$k, 'nombre' => (string)array_key_first($v), 'personas' => $cuantas[$k]];
        }
        usort($lista, fn($a, $b) => strcmp($a['clave'], $b['clave']));
        return [$porId, $lista];
    }
    /** La clave de la empresa de un ID ('' si no está en la base o no tiene empresa). */
    public static function empresaDeId(array $porId, string $codigo): string {
        $k = ControlAccesos::claveId(self::limpiarId($codigo));
        return $k === '' ? '' : ($porId[$k] ?? '');
    }
    /** ¿Ese ID es de la empresa pedida? ('-': sin empresa o no está en la base). Sin ID no es de ninguna. */
    public static function deEmpresa(array $porId, string $codigo, string $emp): bool {
        if ($emp === '') return true;
        if (ControlAccesos::claveId(self::limpiarId($codigo)) === '') return false;
        $e = self::empresaDeId($porId, $codigo);
        return $emp === '-' ? $e === '' : $e === $emp;
    }

    /**
     * Los datos de la base de varios IDs a la vez: [clave => ['nombre', 'empresa', 'cargo']], sólo los que están.
     * Para los reportes y pantallas: el ID es la llave, así que el nombre que se muestra es el de la base, no el que
     * leyó la cámara (lo leído se queda guardado tal cual en el registro).
     */
    public static function datosDeBase(PDO $pdo, array $codigos): array {
        $claves = [];
        foreach ($codigos as $c) { $k = ControlAccesos::claveId(self::limpiarId($c)); if ($k !== '') $claves[$k] = true; }
        if (!$claves) return [];
        $r = [];
        try {
            self::asegurarTablas($pdo);
            foreach (array_chunk(array_map('strval', array_keys($claves)), 500) as $lote) {
                $st = $pdo->prepare("SELECT clave, nombre, empresa, cargo FROM personal WHERE clave IN (" . implode(',', array_fill(0, count($lote), '?')) . ")");
                $st->execute($lote);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) if (trim((string)$f['nombre']) !== '') $r[(string)$f['clave']] = $f;
            }
        } catch (\Throwable $e) {
            error_log('[Personal] datosDeBase: ' . $e->getMessage());
            return [];
        }
        return $r;
    }

    /**
     * Pone el nombre de la base en cada renglón cuyo ID está en ella (en $colNombre) y 'en_base' (sólo si trae ID); los
     * que no están se quedan con lo que leyó la cámara (limpio), que quien lo muestre debe marcar como leído.
     * $extra: otras columnas que también salen de la base, p. ej. ['empresa' => 'empresa'].
     */
    public static function conNombresDeBase(PDO $pdo, array $filas, string $colCodigo = 'codigo', string $colNombre = 'nombre', array $extra = []): array {
        if (!$filas) return $filas;
        $base = self::datosDeBase($pdo, array_column($filas, $colCodigo));
        $sinNombre = [];
        foreach ($filas as $i => &$f) {
            $k = ControlAccesos::claveId(self::limpiarId($f[$colCodigo] ?? ''));
            if ($k === '') continue;
            $f['en_base'] = isset($base[$k]);
            if (!isset($base[$k])) {                               // no está en la base: lo leído, sin lo que no es un nombre
                if (isset($f[$colNombre])) {
                    $f[$colNombre] = self::nombreLeidoLimpio((string)$f[$colNombre]);
                    if ($f[$colNombre] === '') $sinNombre[$i] = (string)$k;
                }
                continue;
            }
            $f[$colNombre] = (string)$base[$k]['nombre'];
            foreach ($extra as $col => $deBase) if (trim((string)($base[$k][$deBase] ?? '')) !== '') $f[$col] = (string)$base[$k][$deBase];
        }
        unset($f);
        // Los registros nuevos de quien no está en la base ya no guardan lo leído como nombre: está aparte (accesos_lecturas).
        // Con el uid del renglón, lo leído en ESE registro; si no, lo más leído de ese ID.
        if ($sinNombre) {
            $uids = [];
            foreach ($sinNombre as $i => $k) if (isset($filas[$i]['uid'])) $uids[] = (string)$filas[$i]['uid'];
            $leidos = self::leidosDe($pdo, array_values($sinNombre), $uids);
            foreach ($sinNombre as $i => $k) {
                $n = $leidos['uid'][(string)($filas[$i]['uid'] ?? '')] ?? ($leidos['clave'][$k] ?? '');
                if ($n !== '') { $filas[$i][$colNombre] = $n; $filas[$i]['nombre_de_lectura'] = true; }
            }
        }
        return $filas;
    }

    /**
     * Lo que leyó la cámara como nombre, sin la etiqueta «NOMBRE» partida por la raya («NONBRE», «NOMIBRE», «NON BRE»…);
     * '' si en realidad es otro renglón de la credencial (alergias, tipo de sangre, empresa, NSS…) o no llega a dos palabras.
     */
    public static function nombreLeidoLimpio(string $s): string {
        $s = trim((string)preg_replace('/\s+/u', ' ', $s));
        if ($s === '') return '';
        $s = trim((string)preg_replace('/^N\s*O\s*[MN]\s*I?\s*[BD]\s*R\s*E\b[\s:.]*/iu', '', $s));
        if (preg_match('/^(A\s*L\s*E\s*R|A\s*L\s*E\s*[A-Z]?\s*G\s*I\s*A|T\s*I\s*P\s*O\b|S\s*A\s*N\s*G\s*R|[ES]\s*M\s*P\s*R\s*E\s*S|C\s*A\s*R\s*G\s*O\b|N\s*\.?\s*S\s*S\b|I\s*M\s*S\s*S\b|O\s*C\s*U\s*P|C\s*R\s*E\s*D\s*E\s*N|I\s*D\s*:)/iu', $s)) return '';
        if (preg_match('/\b(NEGAD[AO]S?|NINGUN[AO]S?|PENICILINA|POSITIVO|NEGATIVO|ALERGIAS?)\b/iu', $s)) return '';       // alergias y tipo de sangre
        return count(preg_split('/\s+/', $s)) >= 2 ? $s : '';
    }
    /** Las letras de un nombre, sin acentos ni espacios (para comparar lo leído con la base). */
    private static function letras(string $s): string {
        $s = mb_strtoupper(trim($s), 'UTF-8');
        $s = strtr($s, ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'Ñ' => 'N']);
        return (string)preg_replace('/[^A-Z]/', '', $s);
    }
    /** Un nombre de la base como puede venir impreso en la credencial: tal cual y, si está como «APELLIDOS, NOMBRE»,
     *  también «NOMBRE APELLIDOS» (sólo letras). */
    private static function formasDeNombre(string $deBase): array {
        $r = [self::letras($deBase)];
        if (strpos($deBase, ',') !== false) {
            [$ap, $no] = array_map('trim', explode(',', $deBase, 2));
            if ($ap !== '' && $no !== '') $r[] = self::letras($no . ' ' . $ap);
        }
        return array_values(array_unique(array_filter($r, fn($x) => $x !== '')));
    }
    /** ¿Lo leído es este nombre de la base? Casi igual completo, o (si sólo se leyó el principio) casi igual a su principio. */
    public static function nombreParecido(string $leido, string $deBase): bool {
        $a = self::letras(self::nombreLeidoLimpio($leido));
        if (strlen($a) < 8) return false;
        foreach (self::formasDeNombre($deBase) as $b) {
            if (1 - levenshtein($a, $b) / max(strlen($a), strlen($b)) >= 0.85) return true;
            if (strlen($a) >= 10 && strlen($a) < strlen($b) && levenshtein($a, substr($b, 0, strlen($a))) <= (int)floor(strlen($a) / 10)) return true;
        }
        return false;
    }
    /**
     * ¿El nombre nuevo de un ID es una CORRECCIÓN del que ya tiene en la base (la misma persona escrita mejor) y no otra
     * persona? Para la planta con IDs fijos (Planta::ids()['fijos'], CDU: el carnet ya está impreso con ese número). Es
     * corrección: las mismas letras (acentos, espacios, puntos, comas); las mismas palabras en otro orden («APELLIDOS, NOMBRE»);
     * todas las palabras del más corto en el otro, con dos o más (se completó o se quitó un apellido: «RAMIRO VILLARREAL» →
     * «RAMIRO VILLARREAL DUARTE»); o un error de dedo: a lo más una letra distinta de cada ocho («DUART,E» → «DUARTE»). Lo
     * demás es otra persona (dos hermanos con otro segundo apellido, «… OCHOA RIVERA» y «… OCHOA GARCIA», también).
     */
    public static function correccionDeNombre(string $antes, string $ahora): bool {
        $a = self::letras($antes); $b = self::letras($ahora);
        if ($a === '' || $b === '') return false;
        if ($a === $b) return true;
        $palabras = function (string $s): array {
            $s = strtr(mb_strtoupper($s, 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'Ñ' => 'N']);
            return array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z]+/', ' ', $s)), 'strlen'));
        };
        $pa = $palabras($antes); $pb = $palabras($ahora);
        $sa = $pa; $sb = $pb; sort($sa); sort($sb);
        if ($sa === $sb) return true;
        [$corto, $largo] = count($pa) <= count($pb) ? [$pa, $pb] : [$pb, $pa];
        if (count($corto) >= 2 && !array_diff($corto, $largo)) return true;
        return levenshtein($a, $b) <= max(1, intdiv(max(strlen($a), strlen($b)), 8));
    }
    /**
     * ¿Lo leído es, COMPLETO, este nombre de la base? Más exigente que nombreParecido (no vale un nombre a medias: a lo
     * más una letra distinta de cada diez): es lo que se pide para cambiar un ID al registrar o para decir que el nombre
     * leído es el de otra persona.
     */
    public static function nombreCompleto(string $leido, string $deBase): bool {
        $a = self::letras(self::nombreLeidoLimpio($leido));
        if (strlen($a) < 12) return false;
        foreach (self::formasDeNombre($deBase) as $b) {
            $max = max(strlen($a), strlen($b));
            if (abs(strlen($a) - strlen($b)) <= (int)floor($max / 10) && levenshtein($a, $b) <= (int)floor($max / 10)) return true;
        }
        return false;
    }
    /** Los IDs a un dígito de distancia: uno distinto (5 dígitos) o uno de más (6: la raya leída como número). */
    private static function vecinosId(string $id): array {
        $r = [];
        if (!ctype_digit($id)) return $r;
        if (strlen($id) === 6) for ($i = 0; $i < 6; $i++) $r[] = ControlAccesos::claveId(substr($id, 0, $i) . substr($id, $i + 1));
        if (strlen($id) === 5) for ($i = 0; $i < 5; $i++) for ($d = 0; $d <= 9; $d++) {
            $c = substr($id, 0, $i) . $d . substr($id, $i + 1);
            if ($c !== $id) $r[] = ControlAccesos::claveId($c);
        }
        return array_values(array_unique($r));
    }
    /**
     * En una lista de un reporte (renglones con id, nombre, empresa, en_base): quien no está en la base pero su ID está a un
     * dígito del de una persona de la base cuyo nombre coincide con el leído, es esa persona con el ID mal leído. Se le pone su
     * nombre y empresa con la nota (y 'corregido' = su ID). Sin el nombre no se adivina: sólo con número y nombre juntos.
     */
    public static function identificarMalLeidos(PDO $pdo, array $l, string $colId = 'id'): array {
        $cand = [];
        foreach ($l as $i => $x) {
            if (!empty($x['en_base']) || trim((string)($x['nombre'] ?? '')) === '') continue;
            $v = self::vecinosId((string)($x[$colId] ?? ''));
            if ($v) $cand[$i] = $v;
        }
        if (!$cand) return $l;
        $base = self::datosDeBase($pdo, array_merge(...array_values($cand)));
        if (!$base) return $l;
        $presentes = [];
        foreach ($l as $x) if (!empty($x['en_base'])) $presentes[ControlAccesos::claveId(self::limpiarId($x[$colId] ?? ''))] = true;
        foreach ($cand as $i => $cs) {
            $quien = array_values(array_filter($cs, fn($c) => isset($base[$c]) && self::nombreParecido((string)$l[$i]['nombre'], (string)$base[$c]['nombre'])));
            if (count($quien) !== 1) continue;
            $b = $base[$quien[0]];
            $idB = self::idMostrado((string)$quien[0]);
            $l[$i]['nombre'] = (string)$b['nombre'] . (isset($presentes[$quien[0]]) ? ' (ID mal leído: es el ' . $idB . ', que ya aparece en la lista)'
                                                                                    : ' (ID mal leído: por el número y el nombre es el ' . $idB . ')');
            $l[$i]['empresa'] = trim((string)$b['empresa']);
            $l[$i]['en_base'] = true;
            $l[$i]['corregido'] = $idB;
        }
        return $l;
    }
    /* ── Lectura validada ────────────────────────────────────────────────────
       El proceso al registrar una credencial:
         1) la cámara lee el ID (la llave de todo);
         2) el nombre que leyó sólo sirve para VALIDAR ese ID contra la base;
         3) el nombre que se guarda y se muestra es siempre el de la base.
       Lo que leyó la cámara queda aparte, como evidencia (accesos_lecturas): nunca es el nombre de nadie. */
    public const R_CONFIRMADO = 'CONFIRMADO';    // el ID está en la base y el nombre leído es el suyo
    public const R_SOLO_ID    = 'SOLO_ID';       // el ID está en la base; no se leyó un nombre que diga algo (vale el ID)
    public const R_DUDA       = 'DUDA';          // el ID está en la base; el nombre leído no se parece al suyo ni es el de otra persona (vale el ID)
    public const R_OTRO       = 'OTRO_NOMBRE';   // el ID está en la base, pero el nombre leído es el de otras personas y no se sabe cuál: revisar
    public const R_CORREGIDO  = 'CORREGIDO';     // el ID leído no era el de la credencial: con la base, es otra persona (queda anotado qué se leyó)
    public const R_FUERA      = 'FUERA';         // el ID no está en la base y no se supo quién es
    public const R_MANUAL     = 'MANUAL';        // el ID lo escribió una persona: no hay lectura que validar
    /** Días que vale una corrección anterior del mismo ID leído (la misma credencial se suele leer mal igual). */
    public const DIAS_PRECEDENTE = 30;

    public static function asegurarLecturas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        // Nace completa: el hosting no deja ALTER. 'revisado' y 'nota' son para que Administración marque lo ya visto.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_lecturas (
               id           INT AUTO_INCREMENT PRIMARY KEY,
               clase        CHAR(1)      NOT NULL DEFAULT 'R',
               uid          VARCHAR(64)  NOT NULL,
               clave        VARCHAR(32)  NOT NULL DEFAULT '',
               codigo_leido VARCHAR(32)  NOT NULL DEFAULT '',
               clave_leida  VARCHAR(32)  NOT NULL DEFAULT '',
               nombre_leido VARCHAR(150) NOT NULL DEFAULT '',
               resultado    VARCHAR(12)  NOT NULL DEFAULT '',
               motivo       VARCHAR(12)  NOT NULL DEFAULT '',
               sugerido     VARCHAR(32)  NOT NULL DEFAULT '',
               capturado    DATETIME     NOT NULL,
               usuario      VARCHAR(50)  NOT NULL DEFAULT '',
               revisado     DATETIME     NULL,
               revisado_por VARCHAR(150) NOT NULL DEFAULT '',
               nota         VARCHAR(255) NOT NULL DEFAULT '',
               UNIQUE KEY uk_lectura (clase, uid),
               KEY idx_clave (clave),
               KEY idx_leida (clave_leida, resultado),
               KEY idx_resultado (resultado, capturado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    private static ?array $todos = null;
    /** Los nombres de toda la base [clave => nombre] (una vez por petición; unas 1,200 personas). */
    private static function todosLosNombres(PDO $pdo): array {
        if (self::$todos === null) {
            self::asegurarTablas($pdo);
            self::$todos = $pdo->query("SELECT clave, nombre FROM personal WHERE nombre <> ''")->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
        }
        return self::$todos;
    }
    /** Quiénes de la base se llaman, completo, como lo leído (claves; se detiene en 10: con dos ya no se sabe quién es). */
    private static function quienesSeLlaman(PDO $pdo, string $leido): array {
        if (strlen(self::letras(self::nombreLeidoLimpio($leido))) < 12) return [];
        $r = [];
        foreach (self::todosLosNombres($pdo) as $clave => $nombre) {
            if (!self::nombreCompleto($leido, (string)$nombre)) continue;
            $r[] = (string)$clave;
            if (count($r) >= 10) break;
        }
        return $r;
    }
    /** El resultado de una validación cuando la lectura se corrige a otra persona de la base. */
    private static function corregidoA(array $r, string $clave, array $persona, string $motivo): array {
        return ['codigo' => self::idMostrado($clave), 'clave' => $clave, 'nombre' => (string)$persona['nombre'],
                'empresa' => trim((string)($persona['empresa'] ?? '')), 'en_base' => true,
                'resultado' => self::R_CORREGIDO, 'motivo' => $motivo, 'sugerido' => ''] + $r;
    }

    /**
     * Valida lo que leyó la cámara contra la base. $codigo: el ID leído; $leido: el nombre que leyó la cámara (sólo
     * evidencia); $manual: el ID lo escribió una persona; $fiable: la página responde de que ese nombre es de ESTA
     * credencial (el lector de la app puede entregar el nombre de la credencial anterior: la página nueva lo descarta si
     * es el de alguien que acaba de pasar por ese equipo y no se leyó en la misma imagen que el ID; una página anterior no
     * lo sabe). Regresa: codigo (con el que se guarda), clave, nombre y empresa (de la base, o '' si no está), en_base,
     * resultado (R_*), motivo (por qué se corrigió), sugerido (el ID que podría ser, sin haber cambiado nada) y
     * codigo_leido (el que llegó).
     * Reglas (js/lectura.js hace lo mismo en el teléfono, menos la corrección anterior, que sólo conoce el servidor). Una
     * credencial trae un solo ID y un solo nombre: si el nombre leído es el de otra persona, lo que se leyó mal es el ID.
     *   · ID en la base y el nombre leído es el suyo (nombreParecido) → CONFIRMADO. Sin un nombre que diga algo → SOLO_ID.
     *   · NÚMERO Y NOMBRE (la evidencia de los reportes, identificarMalLeidos): el nombre leído no es el de ese ID (o el ID
     *     no existe) y sí, COMPLETO (nombreCompleto: no vale el primer renglón solo), el de UNA sola persona de la base
     *     cuyo ID está a un dígito del leído → es ella (CORREGIDO, 'vecino'). Sólo con un nombre fiable; si no, o con el
     *     nombre a medias, nada cambia y queda como sugerido.
     *   · Sólo por el nombre NUNCA se cambia un ID (ni aunque sea, completo, el de una única persona de la base): si el ID
     *     leído es de alguien de la base y el nombre (fiable) es de otra persona o de varias → OTRO_NOMBRE: se guarda con
     *     el ID leído, la nota del registro pide revisarlo y el guardia ve el aviso. Si el ID no existe → FUERA, sugerido.
     *   · ID en la base y un nombre leído que no se parece al suyo ni es el de nadie (o que no es fiable) → DUDA: vale el
     *     ID, sin avisos; queda anotado.
     *   · ID que no puede ser de nadie (más alto que los de la base y que los de las personas nuevas: idImposible) y que
     *     ya se corrigió antes por número y nombre, siempre a la misma persona (últimos DIAS_PRECEDENTE días) → igual que
     *     entonces (CORREGIDO, 'anterior'), si ahora no se leyó el nombre de alguien más: la misma credencial se lee mal
     *     igual, y así su entrada y su salida quedan con el mismo ID aunque en una no se haya leído el nombre.
     *   · ID fuera de la base sin nada de eso → FUERA: sin nombre.
     *   · ID escrito a mano → MANUAL si está en la base, FUERA si no: lo que escribe una persona no se corrige solo.
     */
    public static function validarLectura(PDO $pdo, string $codigo, string $leido, bool $manual = false, bool $fiable = false): array {
        $codigo = self::limpiarId($codigo);
        $k = ControlAccesos::claveId($codigo);
        $r = ['codigo' => $codigo, 'clave' => $k, 'nombre' => '', 'empresa' => '', 'en_base' => false,
              'resultado' => self::R_FUERA, 'motivo' => '', 'sugerido' => '', 'codigo_leido' => $codigo];
        if ($k === '') return $r;
        try {
            $base = self::datosDeBase($pdo, [$codigo]);
            $esta = isset($base[$k]);
            if ($esta) { $r['nombre'] = (string)$base[$k]['nombre']; $r['empresa'] = trim((string)$base[$k]['empresa']); $r['en_base'] = true; }
            if ($manual) { if ($esta) $r['resultado'] = self::R_MANUAL; return $r; }
            $dice = strlen(self::letras(self::nombreLeidoLimpio($leido))) >= 8;        // ¿se leyó un nombre que diga algo?
            if ($esta) {
                $r['resultado'] = self::R_SOLO_ID;
                if (!$dice) return $r;
                if (self::nombreParecido($leido, $r['nombre'])) { $r['resultado'] = self::R_CONFIRMADO; return $r; }
            }
            if ($dice) {
                // Número y nombre: los IDs a un dígito del leído cuya persona se llama como lo leído
                $bv = ($v = self::vecinosId(self::idMostrado($codigo))) ? self::datosDeBase($pdo, $v) : [];
                $vecinos = array_values(array_filter(array_map('strval', array_keys($bv)), fn($c) => $c !== (string)$k));
                // …con el nombre COMPLETO (el primer renglón solo —los nombres de pila— lo comparten muchas personas)
                $cerca = array_values(array_filter($vecinos, fn($c) => self::nombreCompleto($leido, (string)$bv[$c]['nombre'])));
                if (count($cerca) === 1 && $fiable) return self::corregidoA($r, $cerca[0], $bv[$cerca[0]], 'vecino');
                // Indicios que no cambian nada (a lo más, se sugiere): el número con el nombre a medias, o sólo el nombre
                // (completo, en toda la base)
                $medias = $cerca ?: array_values(array_filter($vecinos, fn($c) => self::nombreParecido($leido, (string)$bv[$c]['nombre'])));
                $todos = array_values(array_diff(self::quienesSeLlaman($pdo, $leido), [(string)$k]));
                $r['sugerido'] = count($medias) === 1 ? self::idMostrado($medias[0]) : (!$medias && count($todos) === 1 ? self::idMostrado($todos[0]) : '');
                if ($esta) {
                    $r['resultado'] = $fiable && ($medias || $todos) ? self::R_OTRO : self::R_DUDA;
                    return $r;
                }
            }
            // La misma lectura mala de antes: un ID que no puede ser de nadie y que ya se corrigió (siempre a la misma persona)
            // es esa persona otra vez, salvo que ahora se haya leído el nombre de alguien más
            if (self::idImposible($pdo, (string)$k) && ($c = self::correccionAnterior($pdo, (string)$k)) !== ''
                && ($b = self::datosDeBase($pdo, [$c])[$c] ?? null) && (!$dice || self::nombreParecido($leido, (string)$b['nombre']))) {
                return self::corregidoA($r, $c, $b, 'anterior');
            }
        } catch (\Throwable $e) {
            error_log('[Personal] validarLectura: ' . $e->getMessage());       // la validación nunca impide registrar
        }
        return $r;
    }

    /** Hasta cuántos números arriba del ID más alto de la base puede ser una persona nueva (como Tablero::MARGEN_NUEVOS). */
    public const MARGEN_NUEVOS = 300;
    /** ¿Ese ID (sin ceros) no puede ser de nadie? Es un número más alto que los de la base y que los de las personas nuevas
     *  que falta dar de alta. Uno más bajo sí puede ser de alguien que aún no está en la base: con ése no se supone nada. */
    private static function idImposible(PDO $pdo, string $clave): bool {
        if (!ctype_digit($clave)) return false;
        $max = self::maxIdBase($pdo);
        return $max > 0 && (int)$clave > $max + self::MARGEN_NUEVOS;
    }
    /** A quién se corrigió antes ese ID leído (por número y nombre), si siempre fue a la misma persona; '' si no hay o hay duda. */
    private static function correccionAnterior(PDO $pdo, string $claveLeida): string {
        self::asegurarLecturas($pdo);
        $st = $pdo->prepare("SELECT DISTINCT clave FROM accesos_lecturas
                              WHERE clave_leida = ? AND resultado = ? AND motivo = 'vecino' AND capturado >= ? AND " . Omitidos::fuera($pdo) . " LIMIT 2");
        $st->execute([$claveLeida, self::R_CORREGIDO, date('Y-m-d H:i:s', ControlAccesos::ahora() - self::DIAS_PRECEDENTE * 86400)]);
        $c = $st->fetchAll(PDO::FETCH_COLUMN);
        return count($c) === 1 ? (string)$c[0] : '';
    }

    /** Guarda la evidencia de una lectura (qué se leyó y qué se decidió). Si falla, el registro ya quedó: sólo se anota. */
    public static function guardarLectura(PDO $pdo, string $clase, string $uid, array $v, string $leido, string $capturado, string $usuario = ''): void {
        try {
            self::asegurarLecturas($pdo);
            $leido = self::leidoParaGuardar($leido);
            $leidoId = mb_substr((string)$v['codigo_leido'], 0, 32);
            $pdo->prepare("INSERT IGNORE INTO accesos_lecturas (clase, uid, clave, codigo_leido, clave_leida, nombre_leido, resultado, motivo, sugerido, capturado, usuario)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                ->execute([$clase, $uid, (string)$v['clave'], $leidoId, ControlAccesos::claveId($leidoId), mb_substr($leido, 0, 150),
                           (string)$v['resultado'], (string)($v['motivo'] ?? ''), (string)$v['sugerido'], $capturado, mb_substr($usuario, 0, 50)]);
        } catch (\Throwable $e) {
            error_log('[Personal] guardarLectura: ' . $e->getMessage());
        }
    }

    /**
     * Lo leído que se guarda como evidencia: tal cual (con sus errores de lectura), pero sólo si puede ser un nombre. Si el
     * lector entregó otro renglón de la credencial (alergias, tipo de sangre, NSS, empresa…) no se guarda nada, y de un
     * nombre se quitan los números largos (un NSS pegado): esos datos no deben quedar en el servidor.
     */
    public static function leidoParaGuardar(string $leido): string {
        $s = trim((string)preg_replace('/\s+/u', ' ', $leido));
        if ($s === '' || self::nombreLeidoLimpio($s) === '') return '';
        return mb_substr(trim((string)preg_replace('/\s*\d{6,}/u', '', $s)), 0, 150);
    }

    /** Al eliminar un registro o una incidencia, se va también su lectura. */
    public static function borrarLectura(PDO $pdo, string $clase, string $uid): void {
        try {
            self::asegurarLecturas($pdo);
            $pdo->prepare("DELETE FROM accesos_lecturas WHERE clase = ? AND uid = ?")->execute([$clase, $uid]);
        } catch (\Throwable $e) {
            error_log('[Personal] borrarLectura: ' . $e->getMessage());
        }
    }

    /**
     * Lo que leyó la cámara como nombre, para mostrarlo (con la nota «leído por la cámara») de quien no está en la base:
     * los registros nuevos ya no lo guardan como nombre. Regresa ['uid' => [uid => lo leído en ese registro],
     * 'clave' => [clave => lo más leído de ese ID]], limpio. Lo leído en días omitidos (pruebas) no cuenta.
     */
    public static function leidosDe(PDO $pdo, array $claves, array $uids = []): array {
        $r = ['uid' => [], 'clave' => []];
        $claves = array_values(array_unique(array_filter(array_map('strval', $claves), fn($c) => $c !== '')));
        if (!$claves) return $r;
        $quiere = array_flip(array_map('strval', $uids));
        $por = [];
        try {
            self::asegurarLecturas($pdo);
            foreach (array_chunk($claves, 500) as $lote) {
                $st = $pdo->prepare("SELECT uid, clave, nombre_leido FROM accesos_lecturas WHERE nombre_leido <> '' AND clave IN ("
                                    . implode(',', array_fill(0, count($lote), '?')) . ") AND capturado >= ? AND " . Omitidos::fuera($pdo) . " ORDER BY id DESC LIMIT 5000");
                $st->execute(array_merge($lote, [date('Y-m-d H:i:s', ControlAccesos::ahora() - 120 * 86400)]));      // lo de los últimos 4 meses
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                    $n = mb_strtoupper(self::nombreLeidoLimpio((string)$f['nombre_leido']), 'UTF-8');     // como todo lo demás, en mayúsculas
                    if ($n === '') continue;
                    $por[(string)$f['clave']][] = $n;
                    if (isset($quiere[(string)$f['uid']])) $r['uid'][(string)$f['uid']] = $n;
                }
            }
        } catch (\Throwable $e) {
            error_log('[Personal] leidosDe: ' . $e->getMessage());
            return ['uid' => [], 'clave' => []];
        }
        $r['clave'] = array_map(fn($l) => ControlAccesos::nombreMasLeido($l), $por);
        return $r;
    }

    /** El ID (número) más alto de la base: más arriba, con un margen, son personas nuevas que falta dar de alta. */
    public static function maxIdBase(PDO $pdo): int {
        try { self::asegurarTablas($pdo); return (int)$pdo->query("SELECT MAX(CAST(clave AS UNSIGNED)) FROM personal WHERE clave REGEXP '^[0-9]+$' AND " . self::sinPropios())->fetchColumn(); }
        catch (\Throwable $e) { return 0; }
    }

    /** Cuántas personas tiene la base del personal (0: falta cargarla; sin ella no hay nombres que poner). */
    public static function cuantos(PDO $pdo): int {
        try { self::asegurarTablas($pdo); return (int)$pdo->query("SELECT COUNT(*) FROM personal")->fetchColumn(); }
        catch (\Throwable $e) { return -1; }
    }
    /** ¿Ya hay alguien en la base del personal? (para avisar en los reportes que falta cargarla) */
    public static function hayBase(PDO $pdo): bool {
        try { self::asegurarTablas($pdo); return (bool)$pdo->query("SELECT 1 FROM personal LIMIT 1")->fetchColumn(); }
        catch (\Throwable $e) { return false; }
    }

    private static array $nombres = [];
    /** El nombre de un ID en la base del personal, o '' si no está. */
    public static function nombreDe(PDO $pdo, string $codigo): string {
        $clave = ControlAccesos::claveId(self::limpiarId($codigo));
        if ($clave === '') return '';
        if (!array_key_exists($clave, self::$nombres)) {
            try {
                self::asegurarTablas($pdo);
                $st = $pdo->prepare("SELECT nombre FROM personal WHERE clave = ?");
                $st->execute([$clave]);
                self::$nombres[$clave] = (string)($st->fetchColumn() ?: '');
            } catch (\Throwable $e) {
                error_log('[Personal] nombreDe: ' . $e->getMessage());
                self::$nombres[$clave] = '';
            }
        }
        return self::$nombres[$clave];
    }

    private static function tiposDe($v): array {
        $l = is_array($v) ? $v : explode(',', (string)$v);
        $out = [];
        foreach ($l as $t) { $t = strtoupper(trim((string)$t)); if (isset(self::tipos()[$t]) && !in_array($t, $out, true)) $out[] = $t; }
        return $out;
    }
    private static function fechaValida($v): ?string {
        $v = trim((string)$v);
        if ($v === '' || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
        return $v;
    }

    /** Un permiso como lo ven las pantallas. */
    private function filaPermiso(array $f, ?array $usr): array {
        $tipos = self::tiposDe($f['tipos']);
        $propio = ($f['usuario'] ?? '') === ($usr['usuario'] ?? null) && strtotime((string)$f['creado']) >= time() - self::HORAS_PARA_QUITAR * 3600;
        // La planta con la regla permisosEditables (ATC y CDU): el guardia quita cualquier permiso y, con Administración y la planta,
        // cambia su vigencia (pedido del usuario: «que los guardias puedan quitar un permiso de teléfono o en su defecto modificar
        // la vigencia»). Sin la regla (CDU), como siempre: el guardia sólo quita los suyos de sus primeras horas.
        $editables = ControlAccesos::permisosEditables();
        $guardia = $editables && ControlAccesos::esCaseta($usr);
        // La cuenta de permisos de dispositivos electrónicos quita cualquier permiso de un dispositivo electrónico (los administra);
        // los de herramienta, material o mochila, no
        $disp = self::dispositivosPermisos($usr) && self::esPermisoElectronico($tipos, (string)$f['detalle'], (string)($f['origen'] ?? ''));
        $cambio = !empty($f['_cambio']) ? ['por' => (string)$f['_cambio']['usuario_nombre'], 'cuando' => (string)$f['_cambio']['cuando'],
                                           'antes' => $f['_cambio']['antes'] ? (string)$f['_cambio']['antes'] : ''] : null;
        return [
            'id' => (int)$f['id'], 'uid' => (string)$f['uid'], 'clave' => (string)$f['clave'],
            'tipos' => $tipos, 'nombres' => array_map(fn($t) => self::tipos()[$t], $tipos),
            'detalle' => (string)$f['detalle'], 'vigencia' => $f['vigencia'] ? (string)$f['vigencia'] : '',
            'vencido' => $f['vigencia'] && (string)$f['vigencia'] < date('Y-m-d'),
            'con_foto' => (string)$f['foto'] !== '', 'con_foto_equipo' => !empty($f['foto_equipo']), 'origen' => (string)$f['origen'],
            'creado' => (string)$f['creado'], 'por' => (string)$f['usuario_nombre'],
            'activo' => (bool)$f['activo'], 'quitado_por' => (string)($f['quitado_por'] ?? ''),
            'puede_quitar' => (bool)$f['activo'] && (self::puedeAdministrar($usr) || $propio || $guardia || $disp),
            'puede_vigencia' => (bool)$f['activo'] && $editables && (self::puedeAdministrar($usr) || $guardia),
        ] + ($cambio ? ['cambio' => $cambio] : []);
    }
    /** A cada permiso (filas de personal_permisos) le pone 'foto_equipo': la foto del equipo, si tiene; y '_cambio': el último
        cambio de su vigencia (personal_permisos_cambios), si se le cambió. */
    private function conFotoEquipo(array $filas): array {
        $ids = array_values(array_unique(array_map(fn($f) => (int)$f['id'], $filas)));
        $fotos = []; $cambios = [];
        foreach (array_chunk($ids, 500) as $parte) {
            $marcas = implode(',', array_fill(0, count($parte), '?'));
            $st = $this->pdo->prepare("SELECT permiso_id, foto FROM personal_permisos_fotos WHERE clase = 'E' AND permiso_id IN ($marcas)");
            $st->execute($parte);
            $fotos += $st->fetchAll(PDO::FETCH_KEY_PAIR);
            $st = $this->pdo->prepare("SELECT c.* FROM personal_permisos_cambios c
                                        JOIN (SELECT MAX(id) m FROM personal_permisos_cambios WHERE permiso_id IN ($marcas) GROUP BY permiso_id) u ON c.id = u.m");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $cambios[(int)$c['permiso_id']] = $c;
        }
        foreach ($filas as &$f) {
            $f['foto_equipo'] = (string)($fotos[(int)$f['id']] ?? '');
            if (isset($cambios[(int)$f['id']])) $f['_cambio'] = $cambios[(int)$f['id']];
        }
        return $filas;
    }
    /** Los permisos vigentes (activos) de varias claves: [clave => [permisos]]. */
    private function permisosDe(array $claves, ?array $usr): array {
        $claves = array_values(array_unique(array_filter($claves, fn($c) => $c !== '')));
        if (!$claves) return [];
        $out = [];
        foreach (array_chunk($claves, 500) as $parte) {
            $st = $this->pdo->prepare("SELECT * FROM personal_permisos WHERE activo = 1 AND clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ") ORDER BY creado DESC, id DESC");
            $st->execute($parte);
            foreach ($this->conFotoEquipo($st->fetchAll(PDO::FETCH_ASSOC)) as $f) $out[$f['clave']][] = $this->filaPermiso($f, $usr);
        }
        return $out;
    }

    /* ── Consultar ───────────────────────────────────────────────────────── */

    /** Buscar en la base (por ID o por nombre, empresa o cargo); hasta 200 a la vez. */
    public function listar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $q = trim((string)($p['q'] ?? ''));
        $filtro = (string)($p['filtro'] ?? '');                      // '' | 'permisos'
        $limite = max(1, min(200, (int)($p['limite'] ?? 100)));
        $desde = max(0, (int)($p['desde'] ?? 0));
        $donde = []; $args = [];
        if ($q !== '') {
            $id = self::limpiarId($q);
            $partes = array_filter(explode(' ', textoEstandar($q)));
            $nom = [];
            foreach ($partes as $pt) { $nom[] = "CONCAT(nombre, ' ', empresa, ' ', cargo) LIKE ?"; $args[] = '%' . $pt . '%'; }
            $cond = $nom ? '(' . implode(' AND ', $nom) . ')' : '0';
            if ($id !== '' && preg_match('/\d/', $id)) {
                $cond .= ' OR clave LIKE ?';
                $args[] = ControlAccesos::claveId($id) . '%';
            }
            $donde[] = '(' . $cond . ')';
        }
        if ($filtro === 'permisos') $donde[] = 'clave IN (SELECT clave FROM personal_permisos WHERE activo = 1)';
        $w = $donde ? 'WHERE ' . implode(' AND ', $donde) : '';
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM personal $w");
        $st->execute($args);
        $total = (int)$st->fetchColumn();
        $orden = ($q !== '' && preg_match('/^\d+$/', self::limpiarId($q))) ? 'LENGTH(clave), clave' : 'nombre, clave';
        $st = $this->pdo->prepare("SELECT * FROM personal $w ORDER BY $orden LIMIT $limite OFFSET $desde");
        $st->execute($args);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $perm = $this->permisosDe(array_column($filas, 'clave'), $usr);
        $r = ['status' => 'success', 'total' => $total, 'desde' => $desde,
              'total_base' => (int)$this->pdo->query("SELECT COUNT(*) FROM personal")->fetchColumn(),
              // (donde el sistema pone los IDs —CDU—, sólo los de la base, que son los que se ven aquí; en ATC también los de fuera: fuera_base)
              'con_permisos' => (int)$this->pdo->query("SELECT COUNT(DISTINCT clave) FROM personal_permisos WHERE activo = 1"
                                                      . (Planta::ids()['automaticos'] ? ' AND clave IN (SELECT clave FROM personal)' : ''))->fetchColumn(),
              'personas' => array_map(fn($f) => self::filaPersona($f) + ['permisos' => $perm[$f['clave']] ?? []], $filas),
              'tipos' => self::tipos(),
              // La planta que pone sus IDs (CDU): el ID de alguien nuevo puede quedar vacío (se le pone éste)
              'ids' => Planta::ids()['automaticos'] ? ['automaticos' => true, 'siguiente' => (string)$this->siguienteId()] : ['automaticos' => false]];
        // ATC (el ID es el de la credencial del cliente): los permisos de los IDs que todavía no están en la base, para verlos y
        // quitarlos aquí (pedido del usuario: «necesito poder ingresar un ID aunque no exista en la base de datos y agregarle un
        // permiso de algún dispositivo o herramienta»). En CDU los IDs los pone AVBA: la respuesta no cambia
        if ($desde === 0 && !Planta::ids()['automaticos']) $r['fuera_base'] = $this->permisosFueraDeBase($usr);
        if ($desde === 0 && Requisitos::limiteImss()) $r['limites_imss'] = $this->limitesImss();       // (ATC) la fecha límite del IMSS
        return $r;
    }
    /** Los permisos vigentes de IDs que no están en la base, agrupados por ID (los más recientes primero; hasta 300 permisos). */
    private function permisosFueraDeBase(?array $usr): array {
        $st = $this->pdo->query("SELECT pp.* FROM personal_permisos pp WHERE pp.activo = 1
                                   AND NOT EXISTS (SELECT 1 FROM personal p WHERE p.clave = pp.clave)
                                 ORDER BY pp.creado DESC, pp.id DESC LIMIT 300");
        $out = [];
        foreach ($this->conFotoEquipo($st->fetchAll(PDO::FETCH_ASSOC)) as $f) {
            $k = (string)$f['clave'];
            if (!isset($out[$k])) $out[$k] = ['clave' => $k, 'codigo' => self::idMostrado($k), 'permisos' => []];
            $out[$k]['permisos'][] = $this->filaPermiso($f, $usr);
        }
        return array_values($out);
    }
    private static function filaPersona(array $f): array {
        return ['id' => (int)$f['id'], 'clave' => (string)$f['clave'], 'codigo' => (string)$f['codigo'], 'nombre' => (string)$f['nombre'],
                'empresa' => (string)$f['empresa'], 'cargo' => (string)$f['cargo'],
                'actualizado' => (string)$f['actualizado'], 'actualizado_por' => (string)$f['actualizado_por']]
               + (Planta::idPropio((string)$f['clave']) ? ['propio' => true] : [])    // (CDU) su QR propio: se cambia en la asistencia
               + (Planta::idDocumental((string)$f['clave']) ? ['documental' => true] : []);   // (TMZ) su carnet es del control documental
    }

    /** Una persona (por ID) con sus permisos, también los quitados (historial). */
    public function ficha(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $clave = ControlAccesos::claveId(self::limpiarId($p['codigo'] ?? ''));
        if ($clave === '') return ['status' => 'error', 'message' => 'Escribe el ID.'];
        $st = $this->pdo->prepare("SELECT * FROM personal WHERE clave = ?");
        $st->execute([$clave]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        $st = $this->pdo->prepare("SELECT * FROM personal_permisos WHERE clave = ? ORDER BY activo DESC, creado DESC, id DESC LIMIT 100");
        $st->execute([$clave]);
        $r = ['status' => 'success', 'en_base' => (bool)$f, 'persona' => $f ? self::filaPersona($f) : null, 'clave' => $clave,
              'permisos' => array_map(fn($x) => $this->filaPermiso($x, $usr), $this->conFotoEquipo($st->fetchAll(PDO::FETCH_ASSOC))), 'tipos' => self::tipos()];
        // La planta con la ficha de la persona (CDU): su fotografía, para quitarla si salió mal (pedido del usuario: «al buscar a una
        // persona y seleccionarla, permita eliminar la fotografía que tiene, y la próxima vez que vuelva a escanear, iniciar el proceso
        // desde cero para tener una fotografía mejor»). En ATC no llega nada: la página queda como siempre.
        if (Planta::fichaPersona() && $f) {
            $r['con_ficha'] = true;
            $r['foto_persona'] = (new Personas($this->pdo))->dePersona($clave, $usr)['foto'];
        }
        // (ATC) la fecha límite de su IMSS: aquí se corrige cuando la renueva, sin esperar el siguiente Excel
        if (Requisitos::limiteImss() && $f) $r['limite_imss'] = $this->limiteDe($clave);
        return $r;
    }

    /**
     * PERMISOS_PERSONA (GET; el auxiliar de CDU —auxiliarPermisos—, la cuenta de permisos de dispositivos —dispositivosPermisos—,
     * Administración y la planta; también en la vista previa): para dar permisos de dispositivos electrónicos sin la lista del personal
     * (cargar-base.html y dispositivos.html: js/permisos-dispositivos.js). {q}: quién se llama así o trae ese carnet (coincidencias, hasta
     * BUSCAR_MAX, con cuántas son en total); {codigo}: esa persona (de la base: NO_BASE) con sus permisos vigentes (de todos los tipos:
     * así no se repite uno que ya tiene). (ATC) A la cuenta de permisos de dispositivos, un ID de credencial que no está en la base responde
     * `fuera_base` con sus permisos: también se le dan (como en la caseta). Sin nada, sólo lo de esta cuenta. Siempre responde `tipos`: los
     * que da esta cuenta (el auxiliar y la de dispositivos, sólo los electrónicos: TIPOS_AUXILIAR), `horas_quitar`, `carnet`, `quita_todos`
     * (quita cualquiera de esos permisos, no sólo los suyos de sus primeras horas), `ve_fotos` (puede bajar sus fotos: el auxiliar no) y
     * `fuera_base_ok` (le da permisos a un ID que no está en la base).
     */
    public function permisosPersona(array $p, array $usr): array {
        $aux = self::auxiliarPermisos($usr);
        $disp = self::dispositivosPermisos($usr);
        $admin = self::puedeAdministrar($usr);
        if (!$aux && !$disp && !$admin) return self::sinPermiso();
        $fueraOk = $disp && !Planta::ids()['automaticos'];          // (ATC) el ID es el de la credencial del cliente: cuidado 8
        $r = ['status' => 'success', 'tipos' => ($aux || $disp) ? array_intersect_key(self::tipos(), array_flip(self::TIPOS_AUXILIAR)) : self::tipos(),
              'horas_quitar' => self::HORAS_PARA_QUITAR, 'carnet' => (bool)Planta::carnet(),
              'quita_todos' => $disp || $admin, 've_fotos' => $disp || $admin, 'fuera_base_ok' => $fueraOk];
        $codigo = trim((string)($p['codigo'] ?? ''));
        if ($codigo !== '') {
            $clave = ControlAccesos::claveId(self::limpiarId($codigo));
            if ($clave === '' || !preg_match('/\d/', $clave))
                return ['status' => 'error', 'message' => 'Escribe ' . (Planta::carnet() ? 'el número del carnet' : 'el ID de la credencial') . ' o el nombre de la persona.'] + $r;
            $st = $this->pdo->prepare("SELECT * FROM personal WHERE clave = ?");
            $st->execute([$clave]);
            $f = $st->fetch(PDO::FETCH_ASSOC);
            if (!$f && $fueraOk && self::idDeCredencial(self::limpiarId($codigo))) {
                // Un ID que no está en la base: sus permisos (se guardan con el ID; la caseta los ve al leer esa credencial)
                $r['fuera_base'] = true;
                $r['codigo'] = self::idMostrado(self::limpiarId($codigo));
                $r['clave'] = $clave;
                $r['permisos'] = $this->permisosDe([$clave], $usr)[$clave] ?? [];
                return $r;
            }
            if (!$f) return ['status' => 'error', 'codigo' => 'NO_BASE', 'message' => (Planta::carnet() ? 'El carnet ' : 'El ID ')
                             . Planta::textoCarnet(self::idMostrado(self::limpiarId($codigo))) . ' no está en la base del personal.'] + $r;
            $r['persona'] = ['clave' => (string)$f['clave'], 'codigo' => (string)$f['codigo'], 'carnet' => Planta::textoCarnet((string)$f['codigo']),
                             'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa'], 'cargo' => (string)$f['cargo']];
            $r['permisos'] = $this->permisosDe([(string)$f['clave']], $usr)[(string)$f['clave']] ?? [];
            return $r;
        }
        if (trim((string)($p['q'] ?? '')) !== '') {
            $gente = array_map(fn($f) => ['codigo' => Planta::textoCarnet((string)$f['codigo']), 'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa']],
                               $this->pdo->query("SELECT codigo, nombre, empresa FROM personal")->fetchAll(PDO::FETCH_ASSOC));
            $r += self::coincidencias($gente, $p['q']);
        }
        return $r;
    }

    /**
     * Copia de la base para el teléfono de la caseta (funciona sin señal). Con la versión que ya tiene,
     * sólo responde si cambió.
     */
    public function caja(array $p, array $usr): array {
        $v = $this->version();
        $tiene = (string)($p['version'] ?? '');
        if ($tiene === $v && $v !== '0.0') return ['status' => 'success', 'version' => $v, 'sin_cambios' => true];
        $permisos = [];
        foreach ($this->conFotoEquipo($this->pdo->query("SELECT * FROM personal_permisos WHERE activo = 1 ORDER BY creado DESC, id DESC")->fetchAll(PDO::FETCH_ASSOC)) as $f) {
            $x = $this->filaPermiso($f, $usr);
            unset($x['clave'], $x['activo'], $x['quitado_por'], $x['nombres']);
            $permisos[$f['clave']][] = $x;
        }
        // Si la base (personas) es la misma que ya tiene el teléfono y sólo cambiaron los permisos, van sólo los
        // permisos (pocos datos): la base completa se baja sólo cuando se carga el Excel o se cambia una persona
        // (CDU, ids.propios) Los carnets del cliente del personal de AVBA que ya tiene su QR propio, cuando Administración los apagó:
        // carnet → su QR propio (la caseta no deja entrar con ellos; Asistencia::sustituidos). Va siempre: es poco
        $sust = Planta::ids()['propios'] && class_exists('Asistencia') ? Asistencia::sustituidos($this->pdo) : [];
        $extra = Planta::ids()['propios'] ? ['sustituidos' => $sust ?: new \stdClass()] : [];
        if (strpos($tiene, '.') !== false && explode('.', $tiene)[0] === explode('.', $v)[0]) {
            return ['status' => 'success', 'version' => $v, 'solo_permisos' => true, 'permisos' => $permisos ?: new \stdClass(), 'tipos' => self::tipos()] + $extra;
        }
        $personas = [];
        $req = Requisitos::de($this->pdo);                // requisitos de ingreso (inducción, examen médico, cursos): la caseta avisa sin señal
        foreach ($this->pdo->query("SELECT clave, codigo, nombre, empresa FROM personal")->fetchAll(PDO::FETCH_NUM) as [$c, $cod, $n, $e]) {
            $personas[$c] = isset($req[(string)$c]) ? [$cod, $n, $e, Requisitos::paraTelefono($req[(string)$c])] : [$cod, $n, $e];
        }
        return ['status' => 'success', 'version' => $v, 'total' => count($personas),
                'personas' => $personas ?: new \stdClass(), 'permisos' => $permisos ?: new \stdClass(), 'tipos' => self::tipos()] + $extra;
    }

    /**
     * La copia del SUPERVISOR (supervisor.html; pedido del usuario: «un perfil para supervisor, una pantalla muy básica solo con
     * un botón muy grande que pida escanear qr y muestre todos los cursos Dc3 que tiene activos»): de cada persona sólo su ID,
     * nombre, empresa y sus cursos [[nombre, grupo, fecha, vigencia]] (Requisitos: cu), para consultar sin señal. Sin permisos,
     * sin la salud (certificado médico, antidoping) ni la inducción: no los necesita. Su versión es la de la base (los permisos
     * no la cambian; cargar los requisitos sí). Con la versión que ya tiene el equipo, sólo responde si cambió.
     */
    public function cursosCaja(array $p): array {
        $v = explode('.', $this->version())[0];
        if ((string)($p['version'] ?? '') === $v && $v !== '0') return ['status' => 'success', 'version' => $v, 'sin_cambios' => true];
        $req = Requisitos::de($this->pdo);
        $personas = []; $cursos = 0;
        foreach ($this->pdo->query("SELECT clave, codigo, nombre, empresa FROM personal")->fetchAll(PDO::FETCH_NUM) as [$c, $cod, $n, $e]) {
            $cu = $req[(string)$c]['cu'] ?? [];
            // (CDU) 5.º dato: sus condiciones de trabajo u observaciones (Requisitos::condiciones), si tiene
            $ct = (string)($req[(string)$c]['ct'] ?? '');
            $personas[$c] = $ct !== '' ? [$cod, $n, $e, $cu, $ct] : ($cu ? [$cod, $n, $e, $cu] : [$cod, $n, $e]);
            $cursos += count($cu);
        }
        return ['status' => 'success', 'version' => $v, 'total' => count($personas), 'cursos' => $cursos, 'personas' => $personas ?: new \stdClass()];
    }

    /* ── La consulta en línea (cuidado 25; regla consultaEnLinea de la planta: CDU) ─────────────────────────────────────────
       Pedido del usuario: «Si el equipo está conectado al internet, las consultas deben de ser a la base de datos. Si el equipo no
       tiene internet, las consultas deben de ser locales». Lo de UNA persona, al momento, con el MISMO formato de la copia del equipo
       (caja, cursosCaja): así la página lo usa en lugar de su copia sin cambiar cómo lo enseña. */

    /** Lo de una persona como lo trae la copia de la caseta (caja): su renglón [codigo, nombre, empresa, requisitos] —null si no
        está en la base— y sus permisos vigentes. */
    public function cajaDe(string $clave, ?array $usr): array {
        $st = $this->pdo->prepare("SELECT codigo, nombre, empresa FROM personal WHERE clave = ? LIMIT 1");
        $st->execute([$clave]);
        $f = $st->fetch(PDO::FETCH_NUM);
        $persona = null;
        if ($f) {
            $q = Requisitos::de($this->pdo, [$clave])[$clave] ?? null;
            $persona = $q ? [(string)$f[0], (string)$f[1], (string)$f[2], Requisitos::paraTelefono($q)] : [(string)$f[0], (string)$f[1], (string)$f[2]];
        }
        $st = $this->pdo->prepare("SELECT * FROM personal_permisos WHERE activo = 1 AND clave = ? ORDER BY creado DESC, id DESC");
        $st->execute([$clave]);
        $permisos = [];
        foreach ($this->conFotoEquipo($st->fetchAll(PDO::FETCH_ASSOC)) as $p) {
            $x = $this->filaPermiso($p, $usr);
            unset($x['clave'], $x['activo'], $x['quitado_por'], $x['nombres']);
            $permisos[] = $x;
        }
        return ['persona' => $persona, 'permisos' => $permisos];
    }

    /**
     * CURSOS_PERSONA (supervisor.html con internet; el supervisor, Administración AVBA y el enlace especial): los cursos de UNA
     * persona con el formato de su copia (cursosCaja): [codigo, nombre, empresa, cursos] o null si no está en la base, y la versión
     * de la base (si el equipo tiene otra, baja su copia). Sin permisos ni la salud, como la copia del supervisor. ms: lo que tardó
     * el PHP (ControlAccesos::msPhp; la medición del lector de QR en la planta).
     */
    public function cursosPersona(array $p): array {
        if (!Planta::consultaEnLinea()) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' los cursos se consultan con la copia del equipo.'];
        self::asegurarTablas($this->pdo);
        $clave = ControlAccesos::claveId(self::limpiarId($p['id'] ?? ''));
        if ($clave === '' || !ctype_digit($clave)) return ['status' => 'error', 'message' => 'Escribe el número del carnet.'];
        $st = $this->pdo->prepare("SELECT codigo, nombre, empresa FROM personal WHERE clave = ? LIMIT 1");
        $st->execute([$clave]);
        $f = $st->fetch(PDO::FETCH_NUM);
        $persona = null;
        if ($f) {
            $q = Requisitos::de($this->pdo, [$clave])[$clave] ?? [];
            $cu = $q['cu'] ?? []; $ct = (string)($q['ct'] ?? '');                 // (CDU) como en cursosCaja: sus condiciones de trabajo, 5.º dato
            $persona = $ct !== '' ? [(string)$f[0], (string)$f[1], (string)$f[2], $cu, $ct]
                     : ($cu ? [(string)$f[0], (string)$f[1], (string)$f[2], $cu] : [(string)$f[0], (string)$f[1], (string)$f[2]]);
        }
        return ['status' => 'success', 'clave' => $clave, 'persona' => $persona, 'version' => explode('.', $this->version())[0],
                'ahora' => date('Y-m-d H:i:s', ControlAccesos::ahora()), 'ms' => ControlAccesos::msPhp()];   // ms: lo que tardó el PHP (la medición en la planta)
    }

    /**
     * «Buscar persona» por su nombre con internet (PERSONA_EN_LINEA con q): las personas de la base con TODAS las palabras en su
     * nombre (sin importar acentos ni mayúsculas), como la búsqueda de la copia del equipo; hasta 41 (la pantalla enseña 12 y dice
     * cuántas más). [[codigo, nombre, empresa]] por nombre.
     */
    public function buscarNombre(string $q): array {
        $pal = array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z0-9Ñ ]/u', ' ', textoEstandar($q))), fn($w) => $w !== ''));
        if (!$pal) return [];
        $pal = array_slice($pal, 0, 8);
        $st = $this->pdo->prepare("SELECT codigo, nombre, empresa FROM personal WHERE " . implode(' AND ', array_fill(0, count($pal), 'nombre LIKE ?')) . " ORDER BY nombre, clave LIMIT 41");
        $st->execute(array_map(fn($w) => '%' . addcslashes($w, '%_\\') . '%', $pal));
        return array_map(fn($r) => [(string)$r[0], (string)$r[1], (string)$r[2]], $st->fetchAll(PDO::FETCH_NUM));
    }

    /**
     * Buscar por su NOMBRE a quién imprimirle su carnet o su QR (la impresión individual: «Uno o unos carnets» de carnets.html,
     * «Unos IDs» de qr.html y «Unos QR» de carnet-avba.html; js/buscar-carnet.js), mientras se escribe. Pedido del usuario
     * (15/12/2026): «En la impresión de los QRs necesito que la impresión individual también haga una búsqueda por nombre, que
     * cuando se esté escribiendo un nombre aparezcan las coincidencias». Cada palabra escrita tiene que estar en su nombre (sin
     * importar acentos, mayúsculas ni la Ñ; en cualquier orden y a medias: «villa duar»); una palabra que es un número, en el
     * número de su carnet («0347», «347», «AVBA-0347»). Primero quien tiene más palabras al principio de las suyas y después por
     * nombre; hasta $max, con cuántas son en total. Cada acción le pasa SÓLO a quien ese perfil puede imprimir.
     * $gente: [['codigo' => lo que se escribe en la lista («AVBA-0001», «10001», «90001»), 'nombre', 'empresa' (lo que va abajo)]]
     */
    public const BUSCAR_MAX = 20;
    public static function coincidencias(array $gente, $q, int $max = self::BUSCAR_MAX): array {
        $q = mb_substr((string)$q, 0, 120);
        $c = Planta::carnet();
        if ($c) $q = (string)preg_replace('/\b' . preg_quote((string)$c['prefijo'], '/') . '\s*-?\s*(?=\d)/iu', ' ', $q);   // «AVBA-0347» → 0347
        $norm = fn($s) => strtr(trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/[^A-Z0-9Ñ]+/u', ' ', textoEstandar($s)))), ['Ñ' => 'N']);
        $pal = array_slice(array_values(array_filter(explode(' ', $norm($q)), fn($w) => $w !== '')), 0, 8);
        if (!$pal) return ['personas' => [], 'total' => 0];
        $hay = [];
        foreach ($gente as $g) {
            $n = ' ' . $norm($g['nombre']) . ' ';
            $dig = (string)preg_replace('/\D+/', '', (string)$g['codigo']); $dig0 = ltrim($dig, '0');
            $alInicio = 0; $exacto = 0;
            foreach ($pal as $w) {
                if (ctype_digit($w)) {                      // el número de su carnet, con o sin los ceros de adelante
                    $w0 = ltrim($w, '0');
                    if (strpos($dig, $w) === false && ($w0 === '' || strpos($dig0, $w0) === false)) continue 2;
                    if ($w0 !== '' && strpos($dig0, $w0) === 0) $alInicio++;
                    if ($w0 !== '' && $dig0 === $w0) $exacto++;   // «0001» es el AVBA-0001: primero, antes que el AVBA-1000 o el 10001
                    continue;
                }
                if (strpos($n, $w) === false) continue 2;
                if (strpos($n, ' ' . $w) !== false) $alInicio++;
            }
            $hay[] = [$alInicio, $n, $g, $exacto];
        }
        usort($hay, fn($a, $b) => $b[3] <=> $a[3] ?: $b[0] <=> $a[0] ?: strcmp($a[1], $b[1]) ?: strcmp((string)$a[2]['codigo'], (string)$b[2]['codigo']));
        return ['personas' => array_map(fn($x) => ['codigo' => (string)$x[2]['codigo'], 'nombre' => (string)$x[2]['nombre'],
                                                   'empresa' => (string)($x[2]['empresa'] ?? '')], array_slice($hay, 0, max(1, $max))),
                'total' => count($hay)];
    }

    /** IDs que se leyeron en la caseta y no están en la base (últimos días): para agregarlos o detectar lecturas malas. */
    public function faltantes(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $dias = max(1, min(90, (int)($p['dias'] ?? 30)));
        if (!ControlAccesos::conTarjeta($this->pdo)) return ['status' => 'success', 'ids' => [], 'dias' => $dias];
        $st = $this->pdo->prepare("SELECT codigo, nombre, capturado FROM accesos_registros WHERE codigo <> '' AND fecha >= ? AND "
                                  . Omitidos::fuera($this->pdo) . " ORDER BY capturado");
        $st->execute([date('Y-m-d', time() - $dias * 86400)]);
        $porClave = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) $porClave[ControlAccesos::claveId((string)$f['codigo'])][] = $f;
        if (!$porClave) return ['status' => 'success', 'ids' => [], 'dias' => $dias];
        $en = [];
        foreach (array_chunk(array_map('strval', array_keys($porClave)), 500) as $parte) {
            $st = $this->pdo->prepare("SELECT clave FROM personal WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $c) $en[$c] = true;
        }
        $out = [];
        foreach ($porClave as $clave => $regs) {
            if (isset($en[(string)$clave])) continue;
            // Lo que leyó la cámara, limpio (los registros de antes lo traen en 'nombre'; los nuevos, en accesos_lecturas)
            $leidos = array_values(array_filter(array_map(fn($n) => self::nombreLeidoLimpio((string)$n), array_column($regs, 'nombre')), fn($n) => $n !== ''));
            $out[] = ['codigo' => self::idMostrado(self::limpiarId((string)$regs[count($regs) - 1]['codigo'])), 'clave' => (string)$clave,
                      'nombre' => ControlAccesos::nombreMasLeido($leidos),
                      'lecturas' => count($regs), 'ultima' => (string)$regs[count($regs) - 1]['capturado']];
        }
        usort($out, fn($a, $b) => strcmp($b['ultima'], $a['ultima']));
        $total = count($out);
        $out = array_slice($out, 0, 300);
        $sin = array_column(array_filter($out, fn($x) => $x['nombre'] === ''), 'clave');
        $leidos = $sin ? self::leidosDe($this->pdo, $sin)['clave'] : [];
        foreach ($out as $n => &$x) {
            if ($x['nombre'] === '') $x['nombre'] = (string)($leidos[$x['clave']] ?? '');
            // ¿De quién parece ser? Las mismas reglas del registro: con número y nombre, es esa persona; con menos, sólo se sugiere
            // (sólo en los primeros 80, los que muestra la pantalla: cada uno se compara con toda la base)
            $x['es'] = ''; $x['sugerido'] = ''; $x['parece'] = '';
            if ($x['nombre'] === '' || $n >= 80) continue;
            $v = self::validarLectura($this->pdo, $x['codigo'], $x['nombre'], false, true);    // lo más leído de ese ID en varios días: fiable
            if ($v['resultado'] === self::R_CORREGIDO) { $x['es'] = (string)$v['codigo']; $x['parece'] = (string)$v['nombre']; }
            elseif ($v['sugerido'] !== '') { $x['sugerido'] = (string)$v['sugerido']; $x['parece'] = self::nombreDe($this->pdo, (string)$v['sugerido']); }
        }
        unset($x);
        return ['status' => 'success', 'ids' => $out, 'total' => $total, 'dias' => $dias];
    }

    /* ── Cambiar ─────────────────────────────────────────────────────────── */

    /** Agregar (id = 0) o cambiar una persona: ID, nombre, empresa y cargo. Cambiar el ID se lleva sus permisos. */
    /** (ATC) La fecha límite del IMSS de una persona: {fecha, vencido, texto} (vacía: sin límite) */
    private function limiteDe(string $clave): array {
        $q = Requisitos::de($this->pdo, [$clave])[$clave] ?? null;
        $hoy = date('Y-m-d', ControlAccesos::ahora()); $vi = (string)($q['vi'] ?? '');
        return ['fecha' => $vi, 'vencido' => Requisitos::imssVencido($q, $hoy), 'texto' => $vi !== '' ? Requisitos::textoLimite($vi, $hoy) : ''];
    }
    /** (ATC) Para «Personal y permisos»: quiénes ya no pueden entrar por su IMSS y a quiénes se les vence en 7 días (primero los que faltan). */
    private function limitesImss(): array {
        $hoy = date('Y-m-d', ControlAccesos::ahora()); $en7 = date('Y-m-d', strtotime($hoy . ' 12:00 +7 days'));
        $r = ['hoy' => $hoy, 'con' => 0, 'sin' => 0, 'vencidos' => 0, 'por_vencer' => 0, 'lista' => []];
        $req = Requisitos::de($this->pdo);
        foreach ($this->pdo->query("SELECT clave, codigo, nombre, empresa FROM personal ORDER BY empresa, nombre")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $vi = (string)($req[(string)$f['clave']]['vi'] ?? '');
            if ($vi === '') { $r['sin']++; continue; }
            $r['con']++;
            $ya = $hoy >= $vi;
            if ($ya) $r['vencidos']++; elseif ($vi <= $en7) $r['por_vencer']++; else continue;
            $r['lista'][] = ['codigo' => $f['codigo'], 'nombre' => $f['nombre'], 'empresa' => $f['empresa'], 'fecha' => $vi, 'vencido' => $ya];
        }
        $r['lista'] = array_slice($r['lista'], 0, 1500);
        return $r;
    }
    public function guardar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        // (ATC) la fecha límite de su IMSS (vacía: sin límite); sólo si la página la manda
        $limite = Requisitos::limiteImss() && array_key_exists('limite_imss', $p) ? trim((string)$p['limite_imss']) : null;
        if ($limite !== null && $limite !== '' && Requisitos::fechaLimite($limite, date('Y-m-d', ControlAccesos::ahora())) !== $limite)
            return ['status' => 'error', 'message' => 'Revisa la fecha límite del IMSS: no parece una fecha correcta.'];
        $id = (int)($p['id'] ?? 0);
        $codigo = self::idMostrado(self::limpiarId($p['codigo'] ?? ''));
        $clave = ControlAccesos::claveId($codigo);
        $nombre = mb_substr(textoEstandar($p['nombre'] ?? ''), 0, 150);
        $empresa = mb_substr(textoEstandar($p['empresa'] ?? ''), 0, 150);
        $cargo = mb_substr(textoEstandar($p['cargo'] ?? ''), 0, 150);
        // La planta que pone sus IDs (CDU): a alguien nuevo sin ID se le pone el siguiente (con el candado: nunca dos iguales)
        $candado = ''; $asignado = 0;
        if ($clave === '' && $id === 0 && Planta::ids()['automaticos']) {
            if ($nombre === '') return ['status' => 'error', 'message' => 'Escribe el nombre completo.'];
            // ¿Ya está? Con el mismo nombre se pregunta antes de darle otro ID (puede ser la misma persona dos veces)
            $ya = array_values(array_filter($this->pdo->query("SELECT codigo, nombre FROM personal")->fetchAll(PDO::FETCH_ASSOC),
                                            fn($f) => in_array(self::letras($nombre), self::formasDeNombre((string)$f['nombre']), true)));
            if ($ya && empty($p['aunque_exista'])) {
                return ['status' => 'error', 'mismo_nombre' => ['codigo' => $ya[0]['codigo'], 'nombre' => $ya[0]['nombre']],
                        'message' => 'Ya hay alguien en la base con ese nombre: ' . $ya[0]['nombre'] . ' (ID ' . $ya[0]['codigo'] . '). Si es otra persona, toca «Guardar» otra vez y se agrega con su propio ID.'];
            }
            $candado = $this->candadoIds();
            if ($candado === '') return ['status' => 'error', 'message' => 'En este momento se están poniendo otros IDs: inténtalo de nuevo.'];
            $asignado = $this->siguienteId();
            if ($asignado > self::idTope()) { $this->soltarCandado($candado); return ['status' => 'error', 'message' => 'Ya no quedan IDs de 5 números libres.']; }
            $codigo = self::idMostrado((string)$asignado);
            $clave = ControlAccesos::claveId($codigo);
        }
        if ($clave === '') return ['status' => 'error', 'message' => 'Escribe el ID de la credencial.'];
        if ($nombre === '') return ['status' => 'error', 'message' => 'Escribe el nombre completo.'];
        // (CDU) El QR propio del personal de AVBA es de la asistencia: aquí no se pone, no se cambia ni se quita
        $propioAntes = false;
        if ($id > 0) { $st = $this->pdo->prepare("SELECT clave FROM personal WHERE id = ?"); $st->execute([$id]); $propioAntes = Planta::idPropio((string)$st->fetchColumn()); }
        if ($propioAntes || Planta::idPropio($clave)) {
            $this->soltarCandado($candado);
            return ['status' => 'error', 'message' => self::TXT_PROPIO];
        }
        // (TMZ) Los carnets del control documental se dan, se cambian y se dan de baja en Control documental
        $docAntes = false;
        if ($id > 0) { $st = $this->pdo->prepare("SELECT clave FROM personal WHERE id = ?"); $st->execute([$id]); $docAntes = Planta::idDocumental((string)$st->fetchColumn()); }
        if ($docAntes || Planta::idDocumental($clave)) {
            $this->soltarCandado($candado);
            return ['status' => 'error', 'message' => self::TXT_DOCUMENTAL];
        }
        $st = $this->pdo->prepare("SELECT * FROM personal WHERE clave = ?");
        $st->execute([$clave]);
        $otro = $st->fetch(PDO::FETCH_ASSOC);
        if ($otro && (int)$otro['id'] !== $id) {
            $this->soltarCandado($candado);
            return ['status' => 'error', 'message' => 'El ID ' . $otro['codigo'] . ' ya es de ' . $otro['nombre'] . '.'];
        }
        $quien = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        if ($id === 0) {
            $this->pdo->prepare("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)")
                ->execute([$clave, $codigo, $nombre, $empresa, $cargo, $quien]);
            $id = (int)$this->pdo->lastInsertId();
            if ($asignado) { $this->anotarUltimoId($asignado); $this->soltarCandado($candado); }
            $msg = $asignado ? 'Se agregó ' . $nombre . ' con el ID ' . $codigo . '.' : 'Se agregó ' . $nombre . ' (ID ' . $codigo . ').';
        } else {
            $st = $this->pdo->prepare("SELECT * FROM personal WHERE id = ?");
            $st->execute([$id]);
            $antes = $st->fetch(PDO::FETCH_ASSOC);
            if (!$antes) return ['status' => 'error', 'message' => 'Esa persona ya no está en la base.'];
            if ($antes['clave'] !== $clave) self::antesDeMover($this->pdo);   // antes de la transacción (crear una tabla la cerraría)
            $this->pdo->beginTransaction();
            try {
                $this->pdo->prepare("UPDATE personal SET clave = ?, codigo = ?, nombre = ?, empresa = ?, cargo = ?, actualizado = NOW(), actualizado_por = ? WHERE id = ?")
                    ->execute([$clave, $codigo, $nombre, $empresa, $cargo, $quien, $id]);
                if ($antes['clave'] !== $clave) $this->moverDatosDeId((string)$antes['clave'], $clave, $codigo);   // cambió el ID: lo suyo va con ella
                $this->pdo->commit();
            } catch (\Throwable $e) { $this->pdo->rollBack(); throw $e; }
            // Si esa credencial estaba ligada a un colaborador del control de asistencia, la nueva también queda ligada
            if ($antes['clave'] !== $clave && class_exists('Asistencia')) Asistencia::alCambiarId($this->pdo, (string)$antes['clave'], $clave, $usr);
            $msg = 'Se guardaron los cambios de ' . $nombre . ($antes['clave'] !== $clave ? ' (su ID cambió de ' . $antes['codigo'] . ' a ' . $codigo . ')' : '') . '.';
        }
        // Control de asistencia: si a un ID ligado a un colaborador se le puso otro nombre (o se dio de alta a otra persona
        // con ese ID), esa liga deja de contar desde ahora (queda anotado)
        if (class_exists('Asistencia')) Asistencia::alCambiarBase($this->pdo);
        if ($limite !== null) {
            $qa = Requisitos::de($this->pdo, [$clave])[$clave] ?? null;
            if ((string)($qa['vi'] ?? '') !== $limite) {
                $qn = Requisitos::conLimite(['k' => []] + ($limite !== '' ? ['vi' => $limite] : []), $qa, true);
                if ($qn !== null) Requisitos::guardar($this->pdo, [$clave => [$codigo, $qn]], $quien);
                $msg .= $limite !== '' ? ' ' . Requisitos::textoLimite($limite, date('Y-m-d', ControlAccesos::ahora())) . '.' : ' Quedó sin fecha límite del IMSS.';
            }
        }
        $this->tocarVersion();
        return ['status' => 'success', 'id' => $id, 'codigo' => $codigo, 'message' => $msg] + ($asignado ? ['asignado' => true] : []);
    }

    /** Antes de la transacción de moverDatosDeId: las tablas que usa (fotografías y vetos, los requisitos de ingreso, las ligas de CDU
        y los días omitidos para saber qué foto no cuenta) ya deben existir y los periodos omitidos quedar leídos: un CREATE TABLE
        dentro de la transacción la cerraría. */
    private static function antesDeMover(PDO $pdo): void {
        if (class_exists('Personas')) Personas::asegurar($pdo);
        if (class_exists('Omitidos') && Planta::fichaPersona()) Omitidos::rangos($pdo);
        if (class_exists('Requisitos')) Requisitos::asegurar($pdo);
        if (Planta::ids()['automaticos']) self::asegurarLigas($pdo);
        if (DocumentoOficial::disponible()) DocumentoOficial::asegurar($pdo);
    }

    /**
     * (CDU) Las LIGAS de un carnet viejo a su renglón de la base de ingreso (ver importar, «ya no vienen»): el carnet que ya no viene en
     * el Excel porque la misma persona viene con otro carnet. Quien revisa la carga la aprueba y, mientras los dos nombres sigan siendo
     * los aprobados, en cada carga el carnet viejo toma la empresa, el cargo y los requisitos de su renglón. Una vigente por carnet
     * (vigente 1 | NULL); quitarla deja el historial. Tabla propia (el hosting no deja ALTER): nace completa.
     */
    public static function asegurarLigas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_alias (
               id          INT AUTO_INCREMENT PRIMARY KEY,
               clave       VARCHAR(32)  NOT NULL,
               codigo      VARCHAR(32)  NOT NULL DEFAULT '',
               nombre      VARCHAR(150) NOT NULL DEFAULT '',
               de_clave    VARCHAR(32)  NOT NULL,
               codigo_de   VARCHAR(32)  NOT NULL DEFAULT '',
               nombre_de   VARCHAR(150) NOT NULL DEFAULT '',
               creado      DATETIME     NOT NULL,
               creado_por  VARCHAR(150) NOT NULL DEFAULT '',
               vigente     TINYINT(1)   NULL DEFAULT 1,
               quitado     DATETIME     NULL,
               quitado_por VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_vigente (clave, vigente),
               KEY idx_de (de_clave)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    /** (CDU) Las ligas vigentes: clave del carnet viejo → su renglón. */
    public static function ligas(PDO $pdo): array {
        self::asegurarLigas($pdo);
        $out = [];
        foreach ($pdo->query("SELECT * FROM personal_alias WHERE vigente = 1")->fetchAll(PDO::FETCH_ASSOC) as $f) $out[(string)$f['clave']] = $f;
        return $out;
    }

    /**
     * A una persona se le cambió el ID (a mano en «Personal y permisos», o al cargar el Excel en CDU cuando trae su carnet y antes
     * tenía uno del sistema): lo que es SUYO va con ella —sus permisos, su fotografía y su veto (api/Personas.php)—. Si el ID nuevo
     * ya tuviera una fotografía o un veto vigente, se queda el suyo. El historial (entradas, salidas, incidencias, observaciones)
     * se queda con el ID con el que se registró. Va dentro de la transacción de quien llama (antesDeMover, antes).
     * La fotografía y el veto VIGENTES se vuelven a escribir con otro id (no sólo se les cambia la clave): las tabletas saben si
     * cambiaron por «cuántas.mayor id.suma de ids» (Personas::paraTelefono) y, con el mismo id, no se enterarían (pedirían otra vez
     * su fotografía y no sabrían de su veto hasta que cambiara otro). El uid de la foto se queda (la cola del teléfono la confirma por él).
     */
    private function moverDatosDeId(string $antes, string $nueva, string $codigo): void {
        // Desde ahora tiene este carnet (su renglón ya pasó al ID nuevo): «Carnets de ingreso» por fecha lo cuenta como nuevo, para
        // imprimirle el suyo (carnetsIngreso; `creado` no se usa para otra cosa)
        $this->pdo->prepare("UPDATE personal SET creado = NOW() WHERE clave = ?")->execute([$nueva]);
        $this->pdo->prepare("UPDATE personal_permisos SET clave = ?, actualizado = NOW() WHERE clave = ?")->execute([$nueva, $antes]);
        // Sus requisitos de ingreso (antes se quedaban en el ID de antes y la caseta ya no le revisaba nada, ni la ruta crítica, hasta la
        // siguiente carga). Lo que hubiera guardado en el ID nuevo es de nadie (de un cambio de ID de antes): se queda el suyo
        if (class_exists('Requisitos')) {
            $this->pdo->prepare("DELETE FROM personal_requisitos WHERE clave = ?")->execute([$nueva]);
            $this->pdo->prepare("UPDATE personal_requisitos SET clave = ?, codigo = ? WHERE clave = ?")->execute([$nueva, $codigo, $antes]);
        }
        // (CDU) sus ligas: la de su carnet viejo y las de otros carnets ligados a su renglón
        if (Planta::ids()['automaticos']) {
            $this->pdo->prepare("UPDATE personal_alias SET clave = ?, codigo = ? WHERE clave = ?")->execute([$nueva, $codigo, $antes]);
            $this->pdo->prepare("UPDATE personal_alias SET de_clave = ?, codigo_de = ? WHERE de_clave = ?")->execute([$nueva, $codigo, $antes]);
        }
        if (DocumentoOficial::disponible()) DocumentoOficial::mover($this->pdo, $antes, $nueva, $codigo);     // (TMZ) su INE, su licencia…
        if (!class_exists('Personas')) return;
        foreach (['personal_fotos', 'personal_vetos'] as $t) {
            $this->pdo->prepare("UPDATE $t SET clave = ?, codigo = ? WHERE clave = ? AND vigente IS NULL")->execute([$nueva, $codigo, $antes]);   // su historial
            $st = $this->pdo->prepare("SELECT * FROM $t WHERE clave = ? AND vigente = 1");
            $st->execute([$antes]);
            $f = $st->fetch(PDO::FETCH_ASSOC);
            if (!$f) continue;
            // El ID nuevo tiene una fotografía de un día omitido (pruebas: no cuenta) y la suya sí cuenta: la suya toma su lugar
            if ($t === 'personal_fotos' && Planta::fichaPersona() && class_exists('Omitidos') && !Omitidos::omitido($this->pdo, (string)$f['tomada']) && ($en = Omitidos::en($this->pdo, 'tomada')) !== '0')
                $this->pdo->prepare("UPDATE personal_fotos SET vigente = NULL, quitada = ?, quitada_por = ? WHERE clave = ? AND vigente = 1 AND $en")
                          ->execute([date('Y-m-d H:i:s', ControlAccesos::ahora()), Personas::POR_OMITIDA, $nueva]);
            $st = $this->pdo->prepare("SELECT COUNT(*) FROM $t WHERE clave = ? AND vigente = 1");
            $st->execute([$nueva]);
            if ((int)$st->fetchColumn() > 0) continue;                    // el ID nuevo ya tiene la suya: se queda ésa
            $this->pdo->prepare("DELETE FROM $t WHERE id = ?")->execute([(int)$f['id']]);
            unset($f['id']);
            $f['clave'] = $nueva;
            $f['codigo'] = $codigo;
            $cols = array_keys($f);
            $this->pdo->prepare("INSERT INTO $t (" . implode(', ', $cols) . ") VALUES (" . implode(', ', array_fill(0, count($cols), '?')) . ")")
                      ->execute(array_values($f));
        }
    }

    /** Quitar a una persona de la base. Sus permisos se dan de baja (quedan en el historial). */
    public function eliminar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $st = $this->pdo->prepare("SELECT * FROM personal WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'Esa persona ya no estaba en la base.'];
        if (Planta::idPropio((string)$f['clave'])) return ['status' => 'error', 'message' => self::TXT_PROPIO];
        if (Planta::idDocumental((string)$f['clave'])) return ['status' => 'error', 'message' => self::TXT_DOCUMENTAL];
        $quien = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        $this->pdo->prepare("DELETE FROM personal WHERE id = ?")->execute([(int)$f['id']]);
        $st = $this->pdo->prepare("UPDATE personal_permisos SET activo = 0, actualizado = NOW(), quitado_por = ? WHERE clave = ? AND activo = 1");
        $st->execute([$quien, $f['clave']]);
        // Sus requisitos de ingreso se van con ella (si vuelve a la base, la siguiente carga del Excel los trae) y, en CDU, su liga
        if (class_exists('Requisitos')) { Requisitos::asegurar($this->pdo); $this->pdo->prepare("DELETE FROM personal_requisitos WHERE clave = ?")->execute([$f['clave']]); }
        if (Planta::ids()['automaticos']) {
            self::asegurarLigas($this->pdo);
            $this->pdo->prepare("UPDATE personal_alias SET vigente = NULL, quitado = NOW(), quitado_por = ? WHERE clave = ? AND vigente = 1")->execute([$quien, $f['clave']]);
        }
        if (DocumentoOficial::disponible()) { DocumentoOficial::asegurar($this->pdo); DocumentoOficial::alEliminar($this->pdo, (string)$f['clave'], $quien); }
        $this->tocarVersion();
        return ['status' => 'success', 'message' => 'Se quitó de la base a ' . $f['nombre'] . ' (ID ' . $f['codigo'] . ')' . ($st->rowCount() ? ' y sus permisos' : '') . '.'];
    }

    /**
     * Agregar un permiso a un ID: desde la caseta (con la foto del pase o del resguardo y la del equipo; llega por la cola
     * del teléfono, un reenvío no lo duplica) o desde personal.html (fotos y/o datos del equipo). $equipo: la foto del
     * equipo (la herramienta, el celular, la computadora…). La pantalla de la caseta la pide; aquí no es obligatoria para
     * que lo que espera en la cola de un teléfono con la página anterior (sólo con la del pase) no se atore.
     */
    public function permisoAgregar(array $p, array $archivo, array $usr, array $equipo = []): array {
        $caseta = ControlAccesos::esCaseta($usr);
        $aux = self::auxiliarPermisos($usr);                         // (CDU) el auxiliar: sólo dispositivos electrónicos (fueraDeAuxiliar)
        $disp = self::dispositivosPermisos($usr);                    // la cuenta de permisos de dispositivos electrónicos: también, sólo ésos
        if (!$caseta && !$aux && !$disp && !self::puedeAdministrar($usr)) return self::sinPermiso();
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) $uid = 'pm-' . bin2hex(random_bytes(12));
        $st = $this->pdo->prepare("SELECT id FROM personal_permisos WHERE uid = ?");
        $st->execute([$uid]);
        if ($ya = $st->fetchColumn()) return ['status' => 'success', 'id' => (int)$ya, 'duplicado' => true];

        $codigo = self::limpiarId($p['codigo'] ?? '');
        $clave = ControlAccesos::claveId($codigo);
        if ($clave === '') return ['status' => 'error', 'message' => 'Falta el ID de la persona.'];
        $tipos = self::tiposDe($p['tipos'] ?? '');
        if (!$tipos) return ['status' => 'error', 'message' => 'Marca qué permiso es: herramienta o material, celular, computadora, radio u otro.'];
        $detalle = mb_substr(trim(preg_replace('/\s+/', ' ', (string)($p['detalle'] ?? ''))), 0, 500);
        // En la planta donde los dispositivos electrónicos sólo los autoriza el administrador de la planta (CDU: celular,
        // computadora o tablet, radio y cualquier otro electrónico), el guardia no los da; las herramientas, sí
        if ($caseta && ($cual = self::soloDeAdministracion($tipos, $detalle, ControlAccesos::permisosDeAdministracion())) !== '') {
            return ['status' => 'error', 'codigo' => 'SOLO_ADMINISTRACION',
                    'message' => 'En esta planta, ' . $cual . ' sólo lo autoriza el administrador de la planta.'];
        }
        if (in_array('OTRO', $tipos, true) && $detalle === '') return ['status' => 'error', 'message' => 'Para «Otro permiso» escribe de qué es.'];
        if ($aux || $disp) {
            if (($fuera = self::fueraDeAuxiliar($tipos, $detalle, $aux ? 'El auxiliar' : 'Esta cuenta')) !== '') return ['status' => 'error', 'codigo' => 'SOLO_ELECTRONICOS', 'message' => $fuera];
            // Sólo a quien está en la base del personal (lo busca por su carnet o su nombre): un número mal escrito no se queda con un
            // permiso. (ATC) La cuenta de permisos de dispositivos, también a un ID de credencial que no está en la base (sólo números):
            // el ID es el de la credencial del cliente y la caseta lo ve al leerla (cuidado 8)
            $en = $this->pdo->prepare("SELECT 1 FROM personal WHERE clave = ?");
            $en->execute([$clave]);
            if (!$en->fetchColumn() && !($disp && !Planta::ids()['automaticos'] && self::idDeCredencial($codigo)))
                return ['status' => 'error', 'message' => (Planta::carnet() ? 'El carnet ' : 'El ID ') . Planta::textoCarnet(self::idMostrado($codigo))
                                                          . ' no está en la base del personal: búscalo por su ' . (Planta::carnet() ? 'carnet' : 'ID') . ' o su nombre.'];
        }
        $vigencia = self::fechaValida($p['vigencia'] ?? '');
        if (trim((string)($p['vigencia'] ?? '')) !== '' && !$vigencia) return ['status' => 'error', 'message' => 'La fecha de vigencia no es válida.'];
        $conFoto = !empty($archivo['tmp_name']) && (int)($archivo['error'] ?? 1) === UPLOAD_ERR_OK;
        $conEquipo = !empty($equipo['tmp_name']) && (int)($equipo['error'] ?? 1) === UPLOAD_ERR_OK;
        if ($caseta && !$conFoto) return ['status' => 'error', 'message' => 'Toma la foto del pase o del resguardo.'];
        if (!$conFoto && !$conEquipo && $detalle === '') return ['status' => 'error', 'message' => 'Sube la foto del pase o del equipo, o escribe los datos del equipo o de la herramienta.'];
        if ($conFoto && ($mal = ControlAccesos::fotoInvalida($archivo))) return ['status' => 'error', 'message' => $mal];
        if ($conEquipo && ($mal = ControlAccesos::fotoInvalida($equipo))) return ['status' => 'error', 'message' => 'Foto del equipo: ' . $mal];
        $foto = ''; $mini = ''; $fe = null;
        if ($conFoto) {
            $g = ControlAccesos::guardarFoto($archivo, $uid, date('Y-m-d'), 'permisos');
            if (!$g) return ['status' => 'error', 'message' => 'No se pudo guardar la foto en el servidor.'];
            [$foto, $mini] = $g;
        }
        if ($conEquipo) {
            $fe = ControlAccesos::guardarFoto($equipo, $uid . '-equipo', date('Y-m-d'), 'permisos');
            if (!$fe) return ['status' => 'error', 'message' => 'No se pudo guardar la foto del equipo en el servidor.'];
        }
        try {
            $this->pdo->prepare(
                "INSERT INTO personal_permisos (uid, clave, tipos, detalle, vigencia, foto, foto_mini, origen, creado, usuario, usuario_nombre, activo, actualizado)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, 1, NOW())")
                ->execute([$uid, $clave, implode(',', $tipos), $detalle, $vigencia, $foto, $mini, $caseta ? 'caseta' : ($aux ? 'auxiliar' : ($disp ? 'dispositivos' : 'admin')),
                           mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') {                             // el mismo envío llegó dos veces a la vez
                $st->execute([$uid]);
                if ($ya = $st->fetchColumn()) return ['status' => 'success', 'id' => (int)$ya, 'duplicado' => true];
            }
            throw $e;
        }
        $id = (int)$this->pdo->lastInsertId();
        if ($fe) $this->pdo->prepare("INSERT INTO personal_permisos_fotos (permiso_id, clase, foto, foto_mini, creado) VALUES (?, 'E', ?, ?, NOW())")
                           ->execute([$id, $fe[0], $fe[1]]);
        $this->tocarVersion('permisos_version');
        $nombres = implode(' y ', array_map(fn($t) => mb_strtolower(self::tipos()[$t]), $tipos));
        return ['status' => 'success', 'id' => $id, 'message' => ucfirst($nombres) . (count($tipos) > 1 ? ' guardados' : ' guardado') . ' para el ID ' . self::idMostrado($codigo) . '.'];
    }

    /** Quitar un permiso (Administración, o quien lo agregó en las primeras horas; con la regla permisosEditables —ATC y CDU—, también
        el guardia, cualquiera). Queda en el historial con quién lo quitó. */
    public function permisoQuitar(array $p, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM personal_permisos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f || !$f['activo']) return ['status' => 'success', 'message' => 'Ese permiso ya no estaba activo.'];
        if (!$this->filaPermiso($f, $usr)['puede_quitar']) {
            if (self::dispositivosPermisos($usr)) return ['status' => 'error', 'message' => 'Esta cuenta sólo quita permisos de dispositivos electrónicos (celular, computadora o '
                . 'tablet, radio u otro dispositivo electrónico). Los de herramienta o material' . (isset(self::tipos()['MOCHILA']) ? ' y los de mochila' : '')
                . ' los quita la caseta o el administrador de la planta.'];
            return ['status' => 'error', 'message' => 'Sólo Administración (o quien lo agregó, en las primeras ' . self::HORAS_PARA_QUITAR . ' horas) puede quitar un permiso.'];
        }
        $this->pdo->prepare("UPDATE personal_permisos SET activo = 0, actualizado = NOW(), quitado_por = ? WHERE id = ?")
            ->execute([mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150), (int)$f['id']]);
        $this->tocarVersion('permisos_version');
        return ['status' => 'success', 'message' => 'Se quitó el permiso de ' . self::textoTipos($f) . ' del ID ' . self::idMostrado((string)$f['clave']) . '.'];
    }

    /** «celular», «computadora y radio», «otro equipo»: los tipos de un permiso, para los mensajes («el permiso de …»). */
    private static function textoTipos(array $f): string {
        $t = array_map(fn($x) => $x === 'OTRO' ? 'otro equipo' : preg_replace('/^permiso de /u', '', mb_strtolower(self::tipos()[$x] ?? $x)), self::tiposDe($f['tipos']));
        return $t ? implode(' y ', $t) : 'equipo';
    }

    /**
     * PERMISO_VIGENCIA (regla permisosEditables de la planta: ATC y CDU). Pedido del usuario: «En ATC necesito… que los guardias puedan
     * quitar un permiso de teléfono o en su defecto modificar la vigencia». Cambia la vigencia de un permiso activo (Administración,
     * la planta y el guardia): una fecha (también una que ya pasó: el permiso queda vencido y la caseta lo enseña en rojo) o vacía
     * (sin fecha de vencimiento). Queda en personal_permisos_cambios con quién, cuándo y la de antes; las tabletas lo saben en
     * menos de un minuto (sube la versión de los permisos). Con internet: no va por la cola del teléfono.
     */
    public function permisoVigencia(array $p, array $usr): array {
        if (!ControlAccesos::permisosEditables()) {
            return ['status' => 'error', 'message' => 'En esta planta la vigencia de un permiso no se cambia: quítalo y agrégalo de nuevo.'];
        }
        $st = $this->pdo->prepare("SELECT * FROM personal_permisos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'error', 'message' => 'No se encontró ese permiso.'];
        if (!$f['activo']) return ['status' => 'error', 'message' => 'Ese permiso ya no está activo: se quitó' . ($f['quitado_por'] !== '' ? ' (' . $f['quitado_por'] . ')' : '') . '.'];
        if (!$this->filaPermiso($f, $usr)['puede_vigencia']) return self::sinPermiso();
        $txt = trim((string)($p['vigencia'] ?? ''));
        $nueva = $txt === '' ? null : self::fechaValida($txt);
        if ($txt !== '' && !$nueva) return ['status' => 'error', 'message' => 'La fecha de vigencia no es válida.'];
        if ($nueva && ($nueva < '2000-01-01' || $nueva > date('Y-m-d', strtotime('+10 years')))) return ['status' => 'error', 'message' => 'Revisa el año de la vigencia.'];
        $antes = $f['vigencia'] ? (string)$f['vigencia'] : null;
        if ($antes === $nueva) return ['status' => 'success', 'sin_cambios' => true, 'message' => 'La vigencia ya era ésa.'];
        $this->pdo->prepare("UPDATE personal_permisos SET vigencia = ?, actualizado = NOW() WHERE id = ?")->execute([$nueva, (int)$f['id']]);
        $this->pdo->prepare("INSERT INTO personal_permisos_cambios (permiso_id, antes, ahora, cuando, usuario, usuario_nombre, rol) VALUES (?, ?, ?, NOW(), ?, ?, ?)")
            ->execute([(int)$f['id'], $antes, $nueva, mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150),
                       mb_substr((string)($usr['rol'] ?? ''), 0, 20)]);
        $this->tocarVersion('permisos_version');
        $dmy = fn($d) => substr($d, 8, 2) . '/' . substr($d, 5, 2) . '/' . substr($d, 0, 4);
        $que = 'El permiso de ' . self::textoTipos($f) . ' del ID ' . self::idMostrado((string)$f['clave']);
        $msg = !$nueva ? $que . ' ya no tiene fecha de vencimiento.'
             : ($nueva < date('Y-m-d') ? $que . ' queda VENCIDO (desde el ' . $dmy($nueva) . ').' : $que . ' vale hasta el ' . $dmy($nueva) . '.');
        $st->execute([(int)$f['id']]);
        $fila = $this->filaPermiso($this->conFotoEquipo([$st->fetch(PDO::FETCH_ASSOC)])[0], $usr);
        return ['status' => 'success', 'message' => $msg, 'permiso' => $fila];
    }

    /** La foto del pase o resguardo, o la del equipo ($equipo) (la ven Administración, la planta y los guardias; el cliente no). */
    public function rutaFotoPermiso(int $id, bool $mini, ?array $usr, bool $equipo = false): ?string {
        if (!$usr || ControlAccesos::esCliente($usr)) return null;
        $st = $this->pdo->prepare($equipo ? "SELECT foto, foto_mini FROM personal_permisos_fotos WHERE permiso_id = ? AND clase = 'E'"
                                          : "SELECT foto, foto_mini FROM personal_permisos WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        $rel = ($mini && $f['foto_mini'] !== '') ? $f['foto_mini'] : $f['foto'];
        if ($rel === '' || strpos($rel, '..') !== false) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        return is_file($abs) ? $abs : null;
    }

    /* ── Cargar un Excel ─────────────────────────────────────────────────── */

    /** Qué columna es qué, por su título (ID, nombre o nombres y apellidos, empresa, cargo). */
    private static function adivinarColumnas(array $titulos): array {
        $mapa = ['id' => -1, 'nombre' => -1, 'paterno' => -1, 'materno' => -1, 'empresa' => -1, 'cargo' => -1];
        foreach ($titulos as $i => $t) {
            $t = ' ' . trim((string)preg_replace('/[^A-Z0-9Ñ ]+/u', ' ', textoEstandar($t))) . ' ';
            if (preg_match('/ (NSS|SEGURO|IMSS|CURP|RFC|TELEFONO|CELULAR|CORREO|SANGRE|ALERGIA|FECHA|EDAD) /', $t)) continue;
            if ($mapa['id'] < 0 && preg_match('/ (ID|IDS|CREDENCIAL|GAFETE|CARNET|CARNE|FOLIO|NO|NUM|NUMERO|N|CLAVE) /', $t)) { $mapa['id'] = $i; continue; }
            if ($mapa['paterno'] < 0 && preg_match('/ (PATERNO|APELLIDO PATERNO|PRIMER APELLIDO|1ER APELLIDO) /', $t)) { $mapa['paterno'] = $i; continue; }
            if ($mapa['materno'] < 0 && preg_match('/ (MATERNO|APELLIDO MATERNO|SEGUNDO APELLIDO|2DO APELLIDO) /', $t)) { $mapa['materno'] = $i; continue; }
            if ($mapa['paterno'] < 0 && preg_match('/ APELLIDOS? /', $t)) { $mapa['paterno'] = $i; continue; }
            if ($mapa['nombre'] < 0 && preg_match('/ (NOMBRE|NOMBRES|NOMBRE COMPLETO|TRABAJADOR|EMPLEADO|PERSONA|COLABORADOR) /', $t)) { $mapa['nombre'] = $i; continue; }
            if ($mapa['empresa'] < 0 && preg_match('/ (EMPRESA|COMPANIA|COMPAÑIA|CONTRATISTA|RAZON SOCIAL|PROVEEDOR) /', $t)) { $mapa['empresa'] = $i; continue; }
            if ($mapa['cargo'] < 0 && preg_match('/ (CARGO|PUESTO|CATEGORIA|OFICIO|ESPECIALIDAD|FUNCION) /', $t)) { $mapa['cargo'] = $i; continue; }
        }
        return $mapa;
    }

    /**
     * ¿Es otra vez el renglón de títulos? Un Excel puede repetirlo a media lista: sus celdas del nombre (y del carnet o ID, si hay esa
     * columna) dicen exactamente lo mismo que los títulos («NOMBRE COMPLETO», «CARNET»). Sólo lo exacto: el nombre de una persona
     * nunca es su título (aunque traiga una palabra de título, como «PERSONA»).
     */
    private static function esRenglonDeTitulos(array $r, array $mapa, array $titulos): bool {
        $letras = fn($t) => (string)preg_replace('/[^A-Z]/', '', textoEstandar((string)$t));
        $col = $mapa['nombre'] >= 0 ? $mapa['nombre'] : $mapa['paterno'];
        if ($col < 0) return false;
        $tn = $letras($titulos[$col] ?? '');
        if ($tn === '' || $letras($r[$col] ?? '') !== $tn) return false;
        return $mapa['id'] < 0 || $letras($r[$mapa['id']] ?? '') === $letras($titulos[$mapa['id']] ?? '');
    }

    /**
     * CDU (carnet de ingreso): el Excel del cliente numera los carnets con una fórmula por renglón («GE Y SUS CONTRATISTAS»: el
     * renglón 7 es el AVBA-0002, el 8 el AVBA-0003…). Pedido del usuario: «No puedo corregir el Excel tal cual es como me lo
     * proporcionan, entonces debe de aceptar exactamente ese formato sin ningún cambio» (en el suyo, el primer renglón dice «CARNET»
     * en lugar de AVBA-0001: la fórmula se rompió). El renglón cuya celda del carnet trae el TÍTULO de la columna lleva el número que
     * le toca por su renglón, sólo si: casi todos los números de la hoja siguen la misma cuenta (renglón − número igual en el 90 % o
     * más, con 3 o más), un renglón de junto la confirma (el de abajo trae el que sigue o el de arriba el anterior), el número cabe en
     * el carnet y nadie más de la hoja lo trae. Un «NO» o una celda vacía no son esto (no tienen carnet: reciben un ID del sistema).
     * Regresa: índice del renglón en $datos → el número como va en el carnet («0001»).
     */
    private static function carnetsPorRenglon(array $datos, array $numeros, int $fila, int $colId, string $tituloId, array $carnet): array {
        $letras = fn($t) => (string)preg_replace('/[^A-Z]/', '', textoEstandar((string)$t));
        $tit = $letras($tituloId);
        if ($tit === '') return [];
        $numDe = []; $cuentas = []; $usados = []; $candidatos = [];
        foreach ($datos as $n => $r) {
            $exc = (int)($numeros[$fila + 1 + $n] ?? $fila + $n + 2);      // el renglón como lo ve Excel
            $celda = trim((string)($r[$colId] ?? ''));
            $v = self::limpiarId($celda);
            if (preg_match('/^\d{1,9}$/', $v)) {
                $numDe[$exc] = (int)$v; $usados[(int)$v] = true;
                $cuentas[$exc - (int)$v] = ($cuentas[$exc - (int)$v] ?? 0) + 1;
            } elseif ($celda !== '' && $letras($celda) === $tit) $candidatos[$n] = $exc;
        }
        if (!$candidatos || !$cuentas) return [];
        arsort($cuentas);
        $k = (int)array_key_first($cuentas); $total = array_sum($cuentas);
        if ($total < 3 || $cuentas[$k] < 0.9 * $total) return [];
        $out = [];
        foreach ($candidatos as $n => $exc) {
            $c = $exc - $k;
            if ($c < 1 || strlen((string)$c) > $carnet['digitos'] || isset($usados[$c])) continue;
            if (($numDe[$exc + 1] ?? null) !== $c + 1 && ($numDe[$exc - 1] ?? null) !== $c - 1) continue;
            $out[$n] = str_pad((string)$c, $carnet['digitos'], '0', STR_PAD_LEFT);
            $usados[$c] = true;                                           // (dos «CARNET» nunca reciben el mismo)
        }
        return $out;
    }

    /** Dos nombres de la misma persona (una corrección: «LUIS MORA» → «LUIS ALBERTO MORA»): comparten alguna palabra de 3 letras o más. */
    private static function mismaPersona(string $a, string $b): bool {
        $palabras = fn(string $x) => array_filter(preg_split('/[^A-Z0-9Ñ]+/u', textoEstandar($x)) ?: [], fn($w) => mb_strlen($w) >= 3);
        return (bool)array_intersect($palabras($a), $palabras($b));
    }

    /* ── Cargar permisos desde Excel ────────────────────────────────────────
       Para las listas de equipos ya autorizados (p. ej. «Registro de ingreso de equipos electrónicos»): un
       renglón por equipo con el ID de la persona, su nombre (para revisar que el ID sea de ella), tipo de equipo,
       marca, modelo y número de serie; vigencia y referencia (folio, quién autorizó) son opcionales. Cada renglón
       es un permiso. modo=revisar sólo dice qué va a pasar; modo=aplicar los guarda. No se repite un equipo que
       la persona ya tiene (mismo número de serie, o la misma descripción si no tiene serie). */
    private static function columnasPermisos(array $titulos): array {
        $m = ['id' => -1, 'nombre' => -1, 'tipo' => -1, 'marca' => -1, 'modelo' => -1, 'serie' => -1, 'vigencia' => -1, 'referencia' => -1];
        foreach ($titulos as $i => $t) {
            $t = ' ' . trim((string)preg_replace('/[^A-Z0-9Ñ ]+/u', ' ', textoEstandar($t))) . ' ';
            $prueba = [
                'serie'      => '/ (SERIE|NS|N S|SERIAL|IMEI) /',
                'tipo'       => '/ (TIPO|EQUIPO|DISPOSITIVO|TIPO DE EQUIPO) /',
                'marca'      => '/ MARCA /',
                'modelo'     => '/ MODELO /',
                'vigencia'   => '/ (VIGENCIA|VENCE|VENCIMIENTO|HASTA) /',
                'referencia' => '/ (REFERENCIA|AUTORIZACION|AUTORIZO|FOLIO|OFICIO|VOBO|OBSERVACIONES|NOTA) /',
                'nombre'     => '/ NOMBRE /',
                'id'         => '/ (ID|CREDENCIAL|GAFETE|CARNET|CARNE|CLAVE) /',
            ];
            foreach ($prueba as $k => $re) if ($m[$k] < 0 && preg_match($re, $t)) { $m[$k] = $i; break; }
        }
        return $m;
    }
    /** Del tipo de equipo escrito en la lista a los tipos de permiso */
    /** ¿Este permiso es de los que en esta planta sólo autoriza el administrador de la planta? ($restringidos: la regla
     *  permisosAdministracion; CDU: CELULAR, COMPUTADORA, RADIO y ELECTRONICO —cualquier otro dispositivo electrónico escrito
     *  como «Otro»—). Responde qué es («el permiso de celular», «un dispositivo electrónico») o '' si el guardia lo puede dar.
     *  Un celular, una computadora o un radio escrito como herramienta u «Otro» también cuenta; una herramienta eléctrica, no.
     *  La página de la caseta usa la misma regla (soloDeAdministracion en accesos.html). */
    public static function soloDeAdministracion(array $tipos, string $detalle, array $restringidos): string {
        if (!$restringidos) return '';
        $que = ['CELULAR' => 'el permiso de celular', 'COMPUTADORA' => 'el permiso de computadora o tablet', 'RADIO' => 'el permiso de radio',
                'HERRAMIENTA' => 'el permiso de herramienta o material', 'OTRO' => 'ese permiso'];
        foreach ($tipos as $t) if (in_array($t, $restringidos, true)) return $que[$t] ?? 'ese permiso';
        if (trim($detalle) === '') return '';
        $leido = self::tipoDeEquipo($detalle);
        if (in_array($leido, ['CELULAR', 'COMPUTADORA', 'RADIO'], true) && in_array($leido, $restringidos, true)) return $que[$leido];
        if (in_array('ELECTRONICO', $restringidos, true) && in_array('OTRO', $tipos, true) && self::esElectronico($detalle)) return 'un dispositivo electrónico';
        return '';
    }
    /** ¿El texto nombra un dispositivo electrónico (además de celular, computadora y radio, que reconoce tipoDeEquipo)? No
     *  cuentan las palabras que también son de equipo de seguridad o de trabajo: pantalla (facial), monitor (de gases),
     *  dispositivo (de bloqueo), memoria (de cálculo). */
    public static function esElectronico(string $t): bool {
        $t = ' ' . trim((string)preg_replace('/[^A-Z0-9 ]+/', ' ', strtoupper(iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $t) ?: $t))) . ' ';
        return (bool)preg_match('/ (ELECTRONICOS?|ELECTRONICAS?|CAMARAS?|VIDEOCAMARAS?|GOPRO|BOCINAS?|AUDIFONOS?|AURICULARES?|SMARTWATCH|RELOJ INTELIGENTE|DRON|DRONES|DRONE|USB|DISCO DURO|TECLADOS?|MOUSE|IMPRESORAS?|PROYECTOR|PROYECTORES|CONSOLAS?|POWER ?BANK|GPS|IPOD|KINDLE|GRABADORAS?) /', $t);
    }
    public static function tipoDeEquipo(string $t): string {
        $t = ' ' . trim((string)preg_replace('/[^A-Z0-9 ]+/', ' ', strtoupper(iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $t) ?: $t))) . ' ';
        if (preg_match('/ (CELULAR|TELEFONO|PHONE|IPHONE|SMARTPHONE|MOVIL) /', $t)) return 'CELULAR';
        if (preg_match('/ (RADIO|RADIOS|RADIOCOMUNICADOR|WALKIE|WALKIES|HANDY|HANDIE|TALKIE) /', $t)) return 'RADIO';
        if (preg_match('/ (LAPTOP|LAP TOP|COMPUTADORA|COMPUTO|PC|NOTEBOOK|MACBOOK|TABLET|TABLETA|IPAD) /', $t)) return 'COMPUTADORA';
        if (isset(self::tipos()['MOCHILA']) && preg_match('/ (MOCHILA|MOCHILAS|BACKPACK|MORRAL|MORRALES) /', $t)) return 'MOCHILA';   // (sólo donde existe: CDU)
        if (preg_match('/ (HERRAMIENTAS?|MATERIAL(ES)?|MANGUERAS?|TALADROS?|ROTOMARTILLOS?|ESMERIL(ES)?|ESMERILADORAS?|PULIDORAS?|LLAVES?|PINZAS?|MULTIMETROS?|DESARMADOR(ES)?|DESTORNILLADOR(ES)?'
                     . '|MARTILLOS?|MARROS?|CINCEL(ES)?|SEGUETAS?|FLEXOMETROS?|MATRACAS?|BROCAS?|SOLDADORAS?|SOPLETES?|CAUTIN(ES)?|ESCALERAS?|POLIPASTOS?|ESLINGAS?|GRILLETES?) /', $t)) return 'HERRAMIENTA';
        return 'OTRO';                                                     // pantalla, monitor, teclado…
    }
    private static function fechaDeExcel(string $v): ?string {
        $v = trim($v);
        if ($v === '') return null;
        if (preg_match('/^\d{4}-\d{2}-\d{2}/', $v)) return self::fechaValida(substr($v, 0, 10));
        if (preg_match('#^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$#', $v, $m)) {
            $a = (int)$m[3] < 100 ? 2000 + (int)$m[3] : (int)$m[3];
            return checkdate((int)$m[2], (int)$m[1], $a) ? sprintf('%04d-%02d-%02d', $a, (int)$m[2], (int)$m[1]) : null;
        }
        if (is_numeric($v) && (float)$v > 30000 && (float)$v < 80000) return gmdate('Y-m-d', (int)round(((float)$v - 25569) * 86400));   // fecha de Excel
        return null;
    }
    private static function sinSerie(string $s): bool {
        return (bool)preg_match('/^(|NA|N A|N\/A|S\/N|SN|SIN NUMERO|SIN SERIE|SIN N|NINGUNO|-+|0)$/', textoEstandar($s));
    }

    public function importarPermisos(array $p, array $archivo, array $usr): array {
        $aux = self::auxiliarPermisos($usr);                         // (CDU) el auxiliar: sólo los renglones de dispositivos electrónicos
        if (!$aux && !self::puedeAdministrar($usr)) return self::sinPermiso();
        if (empty($archivo['tmp_name']) || (int)($archivo['error'] ?? 1) !== UPLOAD_ERR_OK) return ['status' => 'error', 'message' => 'Elige el archivo de Excel.'];
        $l = LectorTabla::leer((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
        if (!$l['ok']) return ['status' => 'error', 'message' => $l['message']];
        $numeros = array_keys(array_filter($l['renglones'], fn($r) => implode('', $r) !== ''));
        $ren = array_values(array_filter($l['renglones'], fn($r) => implode('', $r) !== ''));
        if (!$ren) return ['status' => 'error', 'message' => 'El archivo está vacío.'];
        $fila = -1; $mapa = null;
        for ($i = 0; $i < min(10, count($ren)); $i++) {
            $m = self::columnasPermisos($ren[$i]);
            if ($m['id'] >= 0 && $m['tipo'] >= 0) { $fila = $i; $mapa = $m; break; }
        }
        if ($fila < 0) return ['status' => 'error', 'message' => 'No encontré las columnas. El Excel debe tener títulos como: ID, Nombre, Tipo de equipo, Marca, Modelo, Número de serie (Vigencia y Referencia, opcionales).'];
        $col = fn(array $r, int $i) => $i >= 0 ? trim((string)preg_replace('/\s+/u', ' ', (string)($r[$i] ?? ''))) : '';

        $personas = [];
        foreach ($this->pdo->query("SELECT clave, codigo, nombre FROM personal")->fetchAll(PDO::FETCH_ASSOC) as $f) $personas[$f['clave']] = $f;
        $tiene = [];                                                       // clave → [series y descripciones que ya tiene]
        foreach ($this->pdo->query("SELECT clave, detalle FROM personal_permisos WHERE activo = 1")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $tiene[$f['clave']][] = textoEstandar($f['detalle']);
        }
        $nuevos = []; $problemas = []; $ya = 0; $repetidos = 0; $vistos = [];
        foreach (array_slice($ren, $fila + 1) as $n => $r) {
            $num = $numeros[$fila + 1 + $n] ?? $fila + $n + 2;
            $id = self::limpiarId($col($r, $mapa['id']));
            $nombre = $col($r, $mapa['nombre']);
            $tipoTxt = $col($r, $mapa['tipo']);
            if ($id === '' && $tipoTxt === '' && $nombre === '') continue;
            $clave = ControlAccesos::claveId($id);
            if ($id === '' || !preg_match('/\d/', $id)) { $problemas[] = ['renglon' => $num, 'motivo' => 'Sin ID', 'texto' => $nombre]; continue; }
            $p0 = $personas[$clave] ?? null;
            if (!$p0) { $problemas[] = ['renglon' => $num, 'motivo' => 'El ID ' . self::idMostrado($id) . ' no está en la base', 'texto' => $nombre]; continue; }
            if ($nombre !== '' && !self::mismaPersona($p0['nombre'], $nombre)) {
                $problemas[] = ['renglon' => $num, 'motivo' => 'El nombre no coincide con el del ID ' . $p0['codigo'] . ' (' . $p0['nombre'] . ')', 'texto' => $nombre]; continue;
            }
            if ($tipoTxt === '') { $problemas[] = ['renglon' => $num, 'motivo' => 'Sin tipo de equipo', 'texto' => $nombre]; continue; }
            $tipo = self::tipoDeEquipo($tipoTxt);
            if ($aux) {
                // (el auxiliar) «llave USB» o «cargador de taladro inalámbrico»: lo que también es electrónico cuenta como «Otro dispositivo»
                if (in_array($tipo, ['HERRAMIENTA', 'MOCHILA'], true) && self::esElectronico($tipoTxt)) $tipo = 'OTRO';
                if (self::fueraDeAuxiliar([$tipo], $tipoTxt) !== '') {
                    $problemas[] = ['renglon' => $num, 'motivo' => 'No es un dispositivo electrónico (el auxiliar sólo carga celulares, computadoras o tablets, radios y otros dispositivos electrónicos)', 'texto' => $tipoTxt];
                    continue;
                }
            }
            $vigTxt = $col($r, $mapa['vigencia']);
            $vigencia = self::fechaDeExcel($vigTxt);
            if ($vigTxt !== '' && !$vigencia) { $problemas[] = ['renglon' => $num, 'motivo' => 'La vigencia no es una fecha', 'texto' => $vigTxt]; continue; }
            $serie = $col($r, $mapa['serie']);
            $equipo = trim(implode(' ', array_unique(array_filter([$tipoTxt, $col($r, $mapa['marca']), $col($r, $mapa['modelo'])], fn($x) => $x !== '' && !self::sinSerie($x)))));
            $detalle = $equipo . ' · ' . (self::sinSerie($serie) ? 'Sin número de serie' : 'Serie ' . $serie);
            $ref = $col($r, $mapa['referencia']);
            if ($ref !== '') $detalle .= ' · ' . $ref;
            $detalle = mb_substr($detalle, 0, 500);
            // ¿Ya lo tiene? Por número de serie, o por la descripción si no tiene serie
            $huella = self::sinSerie($serie) ? textoEstandar($equipo . ' · Sin número de serie') : 'SERIE ' . textoEstandar($serie);
            if (isset($vistos[$clave . '|' . $huella])) { $repetidos++; continue; }
            $vistos[$clave . '|' . $huella] = 1;
            if (array_filter($tiene[$clave] ?? [], fn($d) => str_contains($d, $huella))) { $ya++; continue; }
            $nuevos[] = ['renglon' => $num, 'clave' => $clave, 'codigo' => $p0['codigo'], 'carnet' => Planta::textoCarnet((string)$p0['codigo']), 'nombre' => $p0['nombre'], 'tipo' => $tipo,
                         'detalle' => $detalle, 'vigencia' => $vigencia];
        }
        $info = ['status' => 'success', 'renglon_titulos' => $numeros[$fila] ?? $fila + 1, 'permisos' => count($nuevos),
                 'personas' => count(array_unique(array_column($nuevos, 'clave'))), 'ya_tienen' => $ya, 'repetidos' => $repetidos,
                 'problemas' => array_slice($problemas, 0, 80), 'total_problemas' => count($problemas),
                 'muestra' => array_map(fn($x) => array_diff_key($x, ['clave' => 1]), array_slice($nuevos, 0, 200))];
        if (($p['modo'] ?? 'revisar') !== 'aplicar') return $info;
        if (!$nuevos) return ['status' => 'error', 'message' => 'No hay permisos nuevos que guardar.'] + $info;
        $ins = $this->pdo->prepare("INSERT INTO personal_permisos (uid, clave, tipos, detalle, vigencia, foto, foto_mini, origen, creado, usuario, usuario_nombre, activo, actualizado)
                                    VALUES (?, ?, ?, ?, ?, '', '', 'excel', NOW(), ?, ?, 1, NOW())");
        $this->pdo->beginTransaction();
        try {
            foreach ($nuevos as $x) $ins->execute(['px-' . bin2hex(random_bytes(12)), $x['clave'], $x['tipo'], $x['detalle'], $x['vigencia'],
                                                    mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
            $this->pdo->commit();
        } catch (\Throwable $e) { $this->pdo->rollBack(); throw $e; }
        $this->tocarVersion('permisos_version');
        $n = count($nuevos);
        return ['aplicado' => true, 'message' => 'Listo: ' . $n . ($n === 1 ? ' permiso guardado' : ' permisos guardados') . ' para ' . $info['personas']
                . ($info['personas'] === 1 ? ' persona' : ' personas') . '. Los teléfonos de la caseta los reciben en menos de un minuto.'] + $info;
    }

    /**
     * Cargar el Excel (o CSV) del personal. modo=revisar: dice qué columnas encontró y qué va a pasar (nuevos,
     * con cambios, iguales, renglones con problema), sin cambiar nada. modo=aplicar: lo guarda (agrega los nuevos
     * y actualiza a los que cambian; no quita a nadie). mapa (opcional): qué columna es qué, si se corrigió a mano.
     * copia_drive (id): en lugar del archivo, la copia que llegó de Drive (api/Drive.php: «Revisar y cargar», sólo la más
     * nueva). solo_seguro (lo usa la copia automática de Drive al aplicar): guarda sólo lo seguro —personas nuevas y
     * cambios de empresa o cargo— y deja en `retenidos` lo que hay que revisar (ver motivoParaRevisar).
     */
    public function importar(array $p, array $archivo, array $usr): array {
        // (ATC) la cuenta con la casilla «Puede subir el Excel de la base» (api/CuentasCarga.php): la revisión de siempre, con sus guardas (abajo)
        $porCuenta = !self::puedeCargar($usr) && CuentasCarga::puede($this->pdo, $usr);
        if (!self::puedeCargar($usr) && !$porCuenta) return self::sinPermiso();
        $auxiliar = ControlAccesos::esAuxiliar($usr);                    // (CDU) el auxiliar: sólo sube el Excel, con sus guardas (abajo)
        $copiaDrive = (int)($p['copia_drive'] ?? 0);
        if ($copiaDrive > 0 && ($auxiliar || $porCuenta)) return ['status' => 'error', 'message' => 'Las copias de Drive las revisa Administración AVBA o el administrador de la planta.'];
        if (($auxiliar || $porCuenta) && !empty($p['solo_seguro'])) return self::sinPermiso();
        // De dónde viene la carga, para el historial (personal_cargas): «Cargar Excel», «Cargar el archivo descargado» de SharePoint,
        // «Revisar y cargar» una copia de Drive o la copia automática de Drive (solo_seguro)
        $origen = !empty($p['solo_seguro']) ? 'drive_auto' : ($copiaDrive > 0 ? 'drive' : (($p['origen'] ?? '') === 'sharepoint' ? 'sharepoint' : 'excel'));
        if ($copiaDrive > 0) {
            if (!class_exists('CopiaDrive')) require_once __DIR__ . '/Drive.php';
            $c = CopiaDrive::copia($this->pdo, $copiaDrive);
            if (!$c) return ['status' => 'error', 'message' => 'Esa copia de Drive ya no está en el servidor (se guardan ' . CopiaDrive::DIAS_COPIAS . ' días).'];
            if (!CopiaDrive::esLaUltima($this->pdo, $copiaDrive)) return ['status' => 'error', 'message' => 'Ya llegó una copia más nueva de Drive: revisa ésa (cierra esta ventana y vuelve a abrirla).'];
            $archivo = ['tmp_name' => $c['ruta'], 'name' => $c['archivo'], 'error' => UPLOAD_ERR_OK, 'size' => (int)@filesize($c['ruta'])];
        }
        if (empty($archivo['tmp_name']) || (int)($archivo['error'] ?? 1) !== UPLOAD_ERR_OK) return ['status' => 'error', 'message' => 'Elige el archivo de Excel.'];
        if (function_exists('set_time_limit')) @set_time_limit(180);
        // La planta que pone sus IDs (CDU): el Excel puede no traer ID; a quien venga sin él se le pone el siguiente
        $auto = Planta::ids()['automaticos'];
        // CDU: el Excel de ingreso trae una hoja por grupo («GE Y SUS CONTRATISTAS», «EMERSON», «PARO»…, cada uno con sus
        // carnets) y se leen todas las que traen la lista del personal (ver abajo, $otrasHojas). ATC: sólo la primera, como siempre
        $otrasHojas = []; $nombreHoja = '';
        if ($auto) {
            $lh = LectorTabla::leerHojas((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
            if (!$lh['ok']) return ['status' => 'error', 'message' => $lh['message']];
            $l = ['ok' => true, 'renglones' => $lh['hojas'][0]['renglones']];
            $nombreHoja = (string)$lh['hojas'][0]['nombre'];
            $otrasHojas = array_slice($lh['hojas'], 1);
        } else {
            $l = LectorTabla::leer((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
            if (!$l['ok']) return ['status' => 'error', 'message' => $l['message']];
        }
        // Cuándo se guardó el Excel (lo anota el propio Excel; null en un .csv): con la regla sharepoint (CDU), la revisión avisa si
        // es más viejo que el último que se cargó (un archivo viejo que siguió en Descargas regresaría la base, IMSS y SUA incluidos)
        $guardado = $auto ? ($lh['guardado'] ?? null) : ($l['guardado'] ?? null);
        // (CDU, regla fechasMesDia) una fecha de salud que se puede leer de dos formas se decide la primera vez que llega contra el día
        // en que se guardó el Excel, no contra el de la carga; después la conserva mientras la celda no cambie (Requisitos::conAntes)
        $refReq = $guardado ? substr((string)$guardado, 0, 10) : null;
        // La fecha la escribe el propio archivo (docProps/core.xml): cualquiera la puede cambiar. LectorTabla acepta hasta 1 día en el futuro
        // (un reloj mal puesto); aquí, más de GUARDADO_FUTURO_S después de la hora del servidor es una fecha que no puede ser: el auxiliar
        // no carga ese archivo (bloqueoAuxiliar) y la fecha que se anota al cargar nunca pasa de la hora de la carga (revisión: con una
        // fecha +23 h se dejaba ~1 día bloqueados al auxiliar y a la copia de Drive)
        $guardadoFuturo = $guardado && strtotime((string)$guardado) > ControlAccesos::ahora() + self::GUARDADO_FUTURO_S;
        $ren = array_values(array_filter($l['renglones'], fn($r) => implode('', $r) !== ''));
        $numeros = array_values(array_keys(array_filter($l['renglones'], fn($r) => implode('', $r) !== '')));   // renglón de Excel de cada uno
        if (!$ren) return ['status' => 'error', 'message' => 'El archivo está vacío.'];
        // El renglón de títulos: el primero (de los primeros 10) donde se reconoce el ID y el nombre (con IDs automáticos,
        // basta el nombre)
        $fila = 0; $mapa = self::adivinarColumnas($ren[0]);
        for ($i = 0; $i < min(10, count($ren)); $i++) {
            $m = self::adivinarColumnas($ren[$i]);
            if (($m['id'] >= 0 || $auto) && ($m['nombre'] >= 0 || $m['paterno'] >= 0)) { $fila = $i; $mapa = $m; break; }
        }
        $titulos = $ren[$fila];
        $pedido = is_array($p['mapa'] ?? null) ? $p['mapa'] : (is_string($p['mapa'] ?? null) ? json_decode((string)$p['mapa'], true) : null);
        if (is_array($pedido)) {
            foreach (array_keys($mapa) as $k) if (isset($pedido[$k]) && is_numeric($pedido[$k]) && (int)$pedido[$k] < max(count($titulos), 200)) $mapa[$k] = (int)$pedido[$k];
            if (isset($pedido['fila']) && is_numeric($pedido['fila'])) { $fila = max(0, min(count($ren) - 1, (int)$pedido['fila'])); $titulos = $ren[$fila]; }
        }
        $base = ['status' => 'success', 'titulos' => $titulos, 'fila_titulos' => $fila, 'renglon_titulos' => $numeros[$fila] ?? $fila + 1, 'mapa' => $mapa,
                 'ids_automaticos' => $auto];
        // Los requisitos de ingreso que traiga el archivo (inducción, certificado médico, antidoping, cursos DC-3): el renglón
        // de arriba de los títulos trae el grupo de cada columna («SALUD (EXAMENES MEDICOS)», «IZAJE», «OTROS»)
        $colsReq = Requisitos::columnas($titulos, $fila > 0 ? $ren[$fila - 1] : []);
        if ((!$auto && $mapa['id'] < 0) || ($mapa['nombre'] < 0 && $mapa['paterno'] < 0)) {
            return ['status' => 'error', 'necesita_columnas' => true, 'message' => $auto ? 'No encontré la columna del nombre. Elígela abajo.'
                                                                                          : 'No encontré qué columna es el ID y cuál el nombre. Elígelas abajo.'] + $base;
        }
        $datos = array_slice($ren, $fila + 1);
        if (count($datos) > LectorTabla::MAX_RENGLONES) return ['status' => 'error', 'message' => 'El archivo tiene más de ' . LectorTabla::MAX_RENGLONES . ' renglones.'];
        // (ATC) La FECHA LÍMITE DEL IMSS (Requisitos::limiteImss; en el registro de inducciones del cliente, la columna P): se reconoce por
        // sus títulos o se elige a mano (mapa.limite; -1: ninguna). Una columna que no trae fechas no se toma
        $conLim = Requisitos::limiteImss(); $limCol = -1; $limTit = ''; $limAviso = ''; $limTexto = []; $hoyL = date('Y-m-d', ControlAccesos::ahora());
        if ($conLim) {
            $abajo = $ren[$fila + 1] ?? [];
            [$limCol, $limTit] = Requisitos::columnaLimite($titulos, $fila > 0 ? $ren[$fila - 1] : [], $abajo);
            $aMano = is_array($pedido) && isset($pedido['limite']) && is_numeric($pedido['limite']) && (int)$pedido['limite'] !== $limCol;
            // los nombres para elegirla: la letra de Excel y su título (o el del renglón de abajo, si ese renglón es de títulos)
            $deTitulos = count(array_filter($abajo, fn($v) => preg_match('/FECHA|VIGENCIA|STATUS|ESTATUS|VENC|INIC/i', (string)$v))) >= 2;
            $base['columnas_limite'] = []; $grupoL = '';
            for ($i = 0, $nL = max(count($titulos), count($abajo)); $i < $nL && $i < 200; $i++) {
                $t = trim((string)($titulos[$i] ?? '')); $b = $deTitulos ? trim((string)($abajo[$i] ?? '')) : '';
                if ($t !== '') $grupoL = $t;
                if ($deTitulos && !preg_match('/FECHA|VIGENCIA|STATUS|ESTATUS|VENC|INIC/i', $b)) $b = '';
                $base['columnas_limite'][] = XlsxSimple::columna($i) . ($b !== '' ? ' · ' . $grupoL . ' · ' . $b : ($t !== '' ? ' · ' . $t : ''));
            }
            if ($aMano) { $limCol = max(-1, min(199, (int)$pedido['limite'])); $limTit = $limCol >= 0 ? (string)preg_replace('/^[A-Z]+ · /', '', $base['columnas_limite'][$limCol] ?? '') : ''; }
            if ($limCol >= 0) {
                $nF = 0; $nT = 0;
                foreach ($datos as $r) if (($v = trim((string)($r[$limCol] ?? ''))) !== '') { if (Requisitos::fechaLimite($v, $hoyL)) $nF++; else $nT++; }
                if (!$nF || $nF < $nT) {
                    $limAviso = 'La columna ' . XlsxSimple::columna($limCol) . ($limTit !== '' ? ' («' . $limTit . '»)' : '') . ' no trae fechas: no se tomó como la fecha límite del IMSS.';
                    $limCol = -1; $limTit = '';
                }
            }
            $base['mapa']['limite'] = $limCol;
        }
        $soloLimite = $conLim && $limCol >= 0 && !empty($p['solo_limite']);   // sólo la fecha del IMSS: sin agregar personas ni cambiar nombres

        $col = fn(array $r, int $i) => $i >= 0 ? trim((string)($r[$i] ?? '')) : '';
        $nuevos = []; $problemas = []; $repetidos = 0;
        $sinId = [];                                                      // IDs automáticos: los que vienen sin ID
        $choques = [];                                                    // ID repetido con OTRA persona: clave → renglones
        $soloId = 0;                                                      // números de carnet ya puestos a renglones sin persona
        $carnetR = Planta::carnet();                                      // CDU: el carnet de ingreso («AVBA-0001»); ATC: null
        $deducidos = [];                                                  // carnets que el Excel trae como «CARNET»: el de su renglón
        // (CDU) todos los renglones con persona del archivo (para la revisión: quién de la base ya no viene, la misma persona con dos
        // carnets) y las claves de los carnets que trae (aunque su renglón no se cargue)
        $filasArchivo = []; $enArchivo = []; $ignorados = [];
        // Los renglones de una hoja (con sus columnas y sus requisitos). $desde: con varias hojas, el renglón de la hoja k es
        // k × HOJA_RENGLONES + su renglón de Excel (la primera hoja, tal cual); al responder se separa en hoja y renglón (conHoja).
        // $tits: su renglón de títulos (el de la columna del carnet, «CARNET», reconoce el renglón que lo trae en lugar de su número)
        $leerHoja = function (array $datos, array $numeros, int $fila, array $mapa, $colsReq, int $desde, array $tits = [])
                    use ($col, $auto, $carnetR, $refReq, $limCol, $hoyL, &$limTexto, &$nuevos, &$problemas, &$sinId, &$choques, &$soloId, &$repetidos, &$deducidos, &$filasArchivo, &$enArchivo): int {
        $personas = 0;
        $tituloId = $mapa['id'] >= 0 ? (string)($tits[$mapa['id']] ?? '') : '';
        $porRenglon = $carnetR && $mapa['id'] >= 0 ? self::carnetsPorRenglon($datos, $numeros, $fila, $mapa['id'], $tituloId, $carnetR) : [];
        foreach ($datos as $n => $r) {
            $num = $desde + ($numeros[$fila + 1 + $n] ?? $fila + $n + 2);  // renglón como lo ve Excel
            $id = self::limpiarId($col($r, $mapa['id']));
            $nombre = trim(implode(' ', array_filter([$col($r, $mapa['nombre']), $col($r, $mapa['paterno']), $col($r, $mapa['materno'])])));
            $nombre = mb_substr(textoEstandar($nombre), 0, 150);
            if ($id === '' && $nombre === '') continue;
            // CDU: el renglón de títulos repetido a media lista (CARNET, NOMBRE COMPLETO…) no es una persona
            if ($auto && $tits && !preg_match('/\d/', $id) && self::esRenglonDeTitulos($r, $mapa, $tits)) continue;
            // CDU: el carnet que el Excel trae como el título de su columna («CARNET») es el que le toca por su renglón (ver
            // carnetsPorRenglon); la revisión lo dice
            if (isset($porRenglon[$n]) && $nombre !== '') {
                $id = $porRenglon[$n];
                $deducidos[] = ['renglon' => $num, 'carnet' => Planta::textoCarnet(self::idMostrado($id)), 'decia' => $col($r, $mapa['id']), 'nombre' => $nombre];
            }
            // Un renglón que sólo trae el número (el Excel ya numera los carnets que todavía no son de nadie: «AVBA-0266»…):
            // no es un error del archivo, simplemente todavía no hay persona; se cuenta y no se carga
            if ($nombre === '' && $col($r, $mapa['empresa']) === '' && $col($r, $mapa['cargo']) === '') { $soloId++; continue; }
            if ($nombre !== '') $personas++;
            $reqR = $colsReq ? Requisitos::deRenglon($r, $colsReq, $refReq) : null;
            // (ATC) la fecha límite de su IMSS (`vi`); lo que no es una fecha no pone límite y la revisión lo dice
            $viTexto = '';
            if ($limCol >= 0) {
                $reqR = $reqR ?? ['k' => []];
                $v = trim((string)($r[$limCol] ?? ''));
                if ($f = Requisitos::fechaLimite($v, $hoyL)) $reqR['vi'] = $f; else $viTexto = $v;
            }
            $empR = mb_substr(textoEstandar($col($r, $mapa['empresa'])), 0, 150);
            // (CDU) ce / cc: la hoja TRAE la columna de la empresa / del cargo (en la base de ingreso, la celda vacía deja vacío el dato)
            $ceR = $mapa['empresa'] >= 0; $ccR = $mapa['cargo'] >= 0;
            if ($auto) {
                $conNum = preg_match('/\d/', $id) === 1;
                if ($conNum) $enArchivo[ControlAccesos::claveId($id)] = true;
                if ($nombre !== '') $filasArchivo[] = ['renglon' => $num, 'codigo' => $conNum ? self::idMostrado($id) : '', 'nombre' => $nombre, 'empresa' => $empR, 'req' => $reqR];
            }
            // IDs automáticos: sin ID (o con algo que no es un número, como «PENDIENTE») se le pone uno después
            if ($auto && $nombre !== '' && !preg_match('/\d/', $id)) {
                $sinId[] = ['nombre' => $nombre, 'empresa' => $empR,
                            'cargo' => mb_substr(textoEstandar($col($r, $mapa['cargo'])), 0, 150), 'renglon' => $num,
                            'req' => $reqR, 'ce' => $ceR, 'cc' => $ccR];
                continue;
            }
            if ($id === '') { $problemas[] = ['renglon' => $num, 'motivo' => 'Sin ID', 'texto' => $nombre]; continue; }
            if ($nombre === '') { $problemas[] = ['renglon' => $num, 'motivo' => 'Sin nombre', 'texto' => $id]; continue; }
            // El ID de la credencial es un número: un nombre o un texto en la columna del ID es un error del archivo
            if (!preg_match('/\d/', $id)) {
                $problemas[] = ['renglon' => $num, 'motivo' => 'El ID no es un número', 'texto' => $col($r, $mapa['id']) . ' · ' . $nombre];
                continue;
            }
            $clave = ControlAccesos::claveId($id);
            // (CDU) Los IDs del QR propio del personal de AVBA son de la asistencia: el Excel del cliente no los pone ni los cambia
            if (Planta::idPropio($clave)) {
                $problemas[] = ['renglon' => $num, 'motivo' => 'El ID ' . self::idMostrado($id) . ' es de un QR propio del personal de AVBA (Control de asistencia): el Excel del cliente no lo carga', 'texto' => $nombre];
                continue;
            }
            // (TMZ) Los carnets del control documental los da Documental al registrar a la persona: el Excel no los carga
            if (Planta::idDocumental($clave)) {
                $problemas[] = ['renglon' => $num, 'motivo' => 'El carnet ' . Planta::textoCarnet(self::idMostrado($id)) . ' es del control documental (lo da AVBA al registrar a la persona en su empresa): el Excel no lo carga', 'texto' => $nombre];
                continue;
            }
            if (isset($nuevos[$clave])) {
                // El mismo ID otra vez: si es la misma persona (comparten alguna palabra del nombre) queda el último
                // renglón; si es otra persona, no se sabe de quién es el ID y no se carga ninguno de los dos
                if (!self::mismaPersona($nuevos[$clave]['nombre'], $nombre)) {
                    $choques[$clave] = ($choques[$clave] ?? [['renglon' => $nuevos[$clave]['renglon'], 'nombre' => $nuevos[$clave]['nombre']]]);
                    $choques[$clave][] = ['renglon' => $num, 'nombre' => $nombre];
                    continue;
                }
                $repetidos++;
                // (ATC) la misma persona en varios renglones (el registro agrega uno por cada inducción): vale su fecha del IMSS más nueva
                if (!empty($nuevos[$clave]['req']['vi']) && is_array($reqR) && ($reqR['vi'] ?? '') < $nuevos[$clave]['req']['vi']) { $reqR['vi'] = $nuevos[$clave]['req']['vi']; $viTexto = ''; }
            }
            if ($viTexto !== '') $limTexto[$clave] = $viTexto; else unset($limTexto[$clave]);
            $nuevos[$clave] = ['clave' => $clave, 'codigo' => self::idMostrado($id), 'nombre' => $nombre,
                               'empresa' => $empR,
                               'cargo' => mb_substr(textoEstandar($col($r, $mapa['cargo'])), 0, 150), 'renglon' => $num,
                               'req' => $reqR, 'ce' => $ceR, 'cc' => $ccR];
        }
        return $personas;
        };
        $personasHoja = $leerHoja($datos, $numeros, $fila, $mapa, $colsReq, 0, $titulos);
        // CDU, las demás hojas: cada una con sus títulos (de sus primeros 10 renglones: aquí sí hacen falta el carnet o ID y el
        // nombre, para no cargar una hoja que no es del personal), sus columnas y sus requisitos de ingreso. Una oculta no se lee.
        $hojas = []; $colsReqOtra = null;
        foreach ($otrasHojas as $k => $h) {
            $nomH = (string)$h['nombre'];
            if (!empty($h['oculta'])) { $hojas[] = ['nombre' => $nomH, 'leida' => false, 'motivo' => 'Está oculta']; continue; }
            $renH = array_values(array_filter($h['renglones'], fn($r) => implode('', $r) !== ''));
            $numH = array_values(array_keys(array_filter($h['renglones'], fn($r) => implode('', $r) !== '')));
            $filaH = -1; $mapaH = null;
            for ($i = 0; $i < min(10, count($renH)); $i++) {
                $m = self::adivinarColumnas($renH[$i]);
                if ($m['id'] >= 0 && ($m['nombre'] >= 0 || $m['paterno'] >= 0)) { $filaH = $i; $mapaH = $m; break; }
            }
            if ($filaH < 0) { $hojas[] = ['nombre' => $nomH, 'leida' => false, 'motivo' => 'No tiene las columnas del carnet (o ID) y del nombre']; continue; }
            $colsReqH = Requisitos::columnas($renH[$filaH], $filaH > 0 ? $renH[$filaH - 1] : []);
            if ($colsReqH && !$colsReqOtra) $colsReqOtra = $colsReqH;
            $n = $leerHoja(array_slice($renH, $filaH + 1), $numH, $filaH, $mapaH, $colsReqH, ($k + 1) * self::HOJA_RENGLONES, $renH[$filaH]);
            $hojas[] = ['nombre' => $nomH, 'leida' => true, 'renglon_titulos' => $numH[$filaH] ?? $filaH + 1, 'personas' => $n];
        }
        if ($otrasHojas) array_unshift($hojas, ['nombre' => $nombreHoja, 'leida' => true, 'renglon_titulos' => $numeros[$fila] ?? $fila + 1, 'personas' => $personasHoja]);
        // Con varias hojas leídas, cada renglón dice de qué hoja es: el renglón «virtual» se separa en hoja y renglón de Excel
        $nombresHojas = array_merge([$nombreHoja], array_map(fn($h) => (string)$h['nombre'], $otrasHojas));
        $variasHojas = count(array_filter($hojas, fn($h) => $h['leida'])) > 1;
        $etiquetaRenglon = fn(int $v): string => ($variasHojas ? '«' . ($nombresHojas[intdiv($v, self::HOJA_RENGLONES)] ?? '') . '» ' : '') . ($v % self::HOJA_RENGLONES);
        $conHoja = function (array $lista) use ($variasHojas, $nombresHojas): array {
            return array_map(function ($x) use ($variasHojas, $nombresHojas) {
                if (!isset($x['renglon'])) return $x;
                $v = (int)$x['renglon'];
                $x['renglon'] = $v % self::HOJA_RENGLONES;
                if ($variasHojas) $x['hoja'] = $nombresHojas[intdiv($v, self::HOJA_RENGLONES)] ?? '';
                return $x;
            }, $lista);
        };
        // (CDU) la base de ingreso: lo que se guardó de cada persona (para decir qué cambia y qué color queda en la caseta)
        $colsReqTodas = $colsReq ?: $colsReqOtra;
        $ingreso = $auto && $colsReqTodas;
        $hoyR = date('Y-m-d', ControlAccesos::ahora());
        $guardReq = $colsReqTodas && ($auto || Requisitos::fechasMesDia()) ? Requisitos::de($this->pdo) : [];
        // (CDU) La nota de un renglón que no se carga: tampoco se actualizan sus requisitos; qué color se queda en la caseta y cuál trae
        // el Excel (así se ve lo que cuesta no aprobar «Es la misma persona»). $clave: la de la base que se queda como está
        $notaReq = function (string $clave, array $x, array $e) use ($ingreso, &$guardReq, $hoyR, $refReq): ?array {
            if (!$ingreso || !is_array($x['req'] ?? null)) return null;
            $qa = $guardReq[$clave] ?? null;
            $qn = Requisitos::conAntes($x['req'], $qa, $refReq);
            return ['hoy' => Requisitos::color($qa, $hoyR, (string)$e['empresa']), 'hoy_por' => Requisitos::porQue($qa, $hoyR, (string)$e['empresa']),
                    'excel' => Requisitos::color($qn, $hoyR, (string)$x['empresa']), 'excel_por' => Requisitos::porQue($qn, $hoyR, (string)$x['empresa']),
                    'cambia' => $qa === null || Requisitos::cambios($qa, $qn, $hoyR) !== []];
        };
        foreach ($choques as $clave => $filas) {
            $codigo = $nuevos[$clave]['codigo'];
            unset($nuevos[$clave]);
            foreach ($filas as $f) {
                $otros = implode(' y ', array_map(fn($o) => $etiquetaRenglon((int)$o['renglon']), array_filter($filas, fn($o) => $o['renglon'] !== $f['renglon'])));
                $problemas[] = ['renglon' => $f['renglon'], 'motivo' => 'ID ' . $codigo . ' repetido con otra persona (renglón ' . $otros . ')', 'texto' => $f['nombre']];
            }
        }
        $existen = [];
        // (CDU) El personal de AVBA con su QR propio no es de la base del cliente: el Excel no lo ve (nadie toma su ID por su nombre,
        // no «ya no viene», no se le cambia nada)
        // (TMZ) Tampoco las personas del control documental (sus carnets los da Documental): ni salen de la base al reemplazarla o
        // sustituirla, ni «ya no vienen»
        foreach ($this->pdo->query("SELECT clave, codigo, nombre, empresa, cargo FROM personal WHERE " . self::sinPropios())->fetchAll(PDO::FETCH_ASSOC) as $f)
            if (!Planta::idDocumental((string)$f['clave'])) $existen[$f['clave']] = $f;
        // (ATC) «Sólo actualizar la fecha límite del IMSS»: quien no está en la base no entra y a quien está no se le cambia nada más. Si el
        // ID es de OTRA persona en la base, su fecha no se le pone a nadie (se dice, para corregir el ID en el Excel)
        $limSinBase = 0;
        if ($soloLimite) foreach ($nuevos as $c => $x) {
            $e = $existen[$c] ?? null;
            if (!$e) { $limSinBase++; unset($nuevos[$c], $limTexto[$c]); continue; }
            if (!self::correccionDeNombre((string)$e['nombre'], (string)$x['nombre']) && !self::nombreParecido((string)$e['nombre'], (string)$x['nombre'])) {
                $problemas[] = ['renglon' => $x['renglon'], 'motivo' => 'El ID ' . $e['codigo'] . ' en la base es de ' . $e['nombre'] . ' y este renglón trae a otra persona: no se le puso la fecha del IMSS', 'texto' => $x['nombre']];
                unset($nuevos[$c], $limTexto[$c]);
                continue;
            }
            $nuevos[$c] = ['nombre' => (string)$e['nombre'], 'empresa' => (string)$e['empresa'], 'cargo' => (string)$e['cargo'], 'codigo' => (string)$e['codigo']] + $x;
        }
        // IDs automáticos (CDU): quien ya está en la base por su nombre conserva su ID; los demás reciben el siguiente, en el
        // orden del archivo. Al guardar, con el candado tomado (dos cargas a la vez no ponen el mismo ID)
        $aplicar = ($p['modo'] ?? 'revisar') === 'aplicar';
        $seguro = $aplicar && !empty($p['solo_seguro']);                 // copia automática de Drive: sola, sólo lo seguro
        $retenidos = [];                                                  // lo que no se guarda solo: [tipo, codigo, nombre, renglon, motivo]
        $candado = ''; $asignados = []; $porNombreBase = 0; $homonimos = []; $parecidos = [];
        $porNombre = [];                                                  // nombre (sólo letras) → claves de la base
        if ($auto) foreach ($existen as $c => $e) foreach (self::formasDeNombre((string)$e['nombre']) as $k) $porNombre[$k][(string)$c] = 1;
        // La planta que pone sus IDs (CDU): quien viene con su ID (el carnet, «AVBA-0001») y ya está en la base con el mismo nombre
        // y OTRO ID que el archivo no trae:
        //  - si ese ID lo puso el sistema (10001…: cuando se cargó no tenía carnet, p. ej. decía «NO») y es la única persona de la
        //    base con ese nombre, ahora que trae su carnet se le CAMBIA el ID por el de su carnet, como «cambiar el ID» en «Personal
        //    y permisos» (se lleva sus permisos, su fotografía y su veto: moverDatosDeId). La revisión lo dice antes de guardar
        //    (`cambios_id`) y la copia automática de Drive lo deja para revisar. Pedido del usuario: «escaneo los qr y me dicen que
        //    no están en la base» (la hoja PARO: 45 personas que decían «NO» ya traen su carnet AVBA-2001…);
        //  - si no (tiene otro carnet, o hay varias personas con ese nombre), no se carga: quedaría dos veces. Se revisa a mano: si
        //    es la misma persona, se le cambia el ID en «Personal y permisos».
        $cambiosId = []; $tomados = []; $detenidosDe = [];
        // (CDU, Administración AVBA) «Reemplazar la base con este Excel» (ver abajo, $reemplazo): quien está en la base con un carnet que el
        // archivo no trae y viene en el archivo con OTRO carnet (la única persona de la base con ese nombre) pasa a ese carnet con lo suyo
        // (fotografía, permisos, veto: moverDatosDeId), como el ID del sistema que pasa a su carnet; sin reemplazar, no se carga (abajo)
        $puedeReemplazar = $ingreso && ($usr['rol'] ?? '') === 'ADMIN' && !$seguro && !$auxiliar;
        $pideReemplazo = $puedeReemplazar && !empty($p['reemplazar']);
        // (CDU, sólo Administración AVBA) «Sustituir toda la base con este Excel» (empezar de cero, sin revisión). Pedido del usuario
        // (15/12/2026, con una revisión llena de avisos): «Dame la opción de subir esta base sin que me haga una validación, solo para
        // sustituir todo y empezar de cero con la información». Es «Reemplazar la base» sin preguntas ni bloqueos: EL EXCEL MANDA. La base
        // queda con exactamente las personas del archivo: un carnet con otro nombre toma el del Excel (sin «Es la misma persona»), quien no
        // viene sale (también quien se agregó a mano; nunca el QR propio de AVBA, que el Excel no ve) y los carnets ligados se sueltan. Los
        // requisitos son los de este archivo; cada fecha de salud dudosa conserva la decisión que se le dio la primera vez mientras su
        // celda no cambie (Requisitos::conAntes: decidirla otra vez contra el día de este archivo pierde lo que se sabía —un antidoping que
        // ya venía en un Excel de noviembre no puede ser del 1 de diciembre— y daba vigentes falsos: medido con las bases reales). No lo
        // detienen la hoja ordenada, un archivo más viejo, una hoja que falta ni cuántos salen: el resumen lo avisa (`sustituir`). Lo que
        // va por ID (entradas y salidas, fotografías, permisos, vetos, incidencias) se queda como está; quien pasa del ID del sistema a su
        // carnet, o a otro carnet que trae el Excel, se lo lleva (como al reemplazar).
        $sustituir = !empty($p['sustituir']);
        if ($sustituir && !$puedeReemplazar)
            return ['status' => 'error', 'codigo' => 'SUSTITUIR', 'message' => 'Sustituir toda la base con un Excel sólo lo hace Administración AVBA, con la base de ingreso del cliente.'] + $base;
        if ($sustituir) $pideReemplazo = true;
        $cambiosCarnet = [];
        // (CDU, IDs fijos) La hoja ORDENADA o con renglones movidos (pasó el 14/12/2026: la hoja PARO del cliente se ordenó de la A a
        // la Z y su columna CARNET, una fórmula que suma 1 al renglón de arriba, le cambió el número a 250 de 252 personas): quien ya
        // está en la base con su carnet llega con OTRO número que la base no tiene y su carnet lo trae otra persona. Antes ese renglón
        // se cargaba como persona nueva (51 personas repetidas en la simulación). Ahora no se carga y se cuenta: con muchos, la hoja
        // parece reordenada (ver $reorden, abajo)
        $fijos = Planta::ids()['fijos'];
        $otroNumero = 0; $reordenHoja = [];                               // renglones así; por hoja (el índice de la hoja)
        if ($auto && $existen) {
            $desdeSistema = Planta::ids()['desde'];
            foreach ($nuevos as $c => $x) {
                if (isset($existen[$c])) continue;
                $enBase = array_map('strval', array_keys($porNombre[self::letras($x['nombre'])] ?? []));
                $fuera = array_values(array_filter($enBase, fn($o) => !isset($nuevos[$o])));
                // …su carnet viene en el archivo, pero con OTRA persona (no una corrección de su nombre)
                $ocupado = $fijos && !$fuera ? array_values(array_filter($enBase, fn($o) => isset($nuevos[$o]) && $nuevos[$o]['nombre'] !== (string)$existen[$o]['nombre']
                                                                            && !self::correccionDeNombre((string)$existen[$o]['nombre'], $nuevos[$o]['nombre']))) : [];
                if ($ocupado && $sustituir) {                             // (sustituir) el Excel manda: entra con el número que trae (se cuenta para el aviso)
                    $otroNumero++;
                    $kh = intdiv((int)$x['renglon'], self::HOJA_RENGLONES);
                    $reordenHoja[$kh] = ($reordenHoja[$kh] ?? 0) + 1;
                    continue;
                }
                if ($ocupado) {
                    $o = $ocupado[0];
                    $carnetO = Planta::textoCarnet((string)$existen[$o]['codigo']);
                    $problemas[] = ['renglon' => $x['renglon'], 'texto' => $x['codigo'] . ' · ' . $x['nombre'], 'reorden' => true,
                                    'motivo' => 'Ya está en la base con el carnet ' . $carnetO . ' y este renglón le pone el ' . Planta::textoCarnet((string)$x['codigo']) .
                                                ', y el ' . $carnetO . ' lo trae en este Excel otra persona (' . $nuevos[$o]['nombre'] . '): no se carga, para que no quede dos veces. ' .
                                                'Revisa que no se hayan recorrido los números del Excel (pasa al ordenar la hoja); si de verdad le dieron otro carnet, ' .
                                                ($auxiliar ? 'avísale a Administración AVBA: le cambia el ID en «Personal y permisos».' : 'cámbiale el ID en «Personal y permisos».')]
                                  + (($nr = $notaReq($o, $x, $existen[$o])) ? ['req' => $nr + ['de' => (string)$existen[$o]['codigo']]] : []);
                    $otroNumero++;
                    $kh = intdiv((int)$x['renglon'], self::HOJA_RENGLONES);
                    $reordenHoja[$kh] = ($reordenHoja[$kh] ?? 0) + 1;
                    unset($nuevos[$c]);
                    continue;
                }
                if (!$fuera) continue;
                $otra = $fuera[0];
                if (isset($tomados[$otra])) continue;                     // ya se le cambió con otro renglón: éste es otro carnet suyo
                $delSistema = count($enBase) === 1 && ctype_digit($otra) && (int)$otra >= $desdeSistema && ctype_digit((string)$c) && (int)$c < $desdeSistema;
                if ($delSistema) {
                    $tomados[$otra] = true;
                    $antes = (string)$existen[$otra]['codigo'];
                    $carnet = Planta::textoCarnet((string)$x['codigo']);
                    if ($seguro) {
                        $retenidos[] = ['tipo' => 'cambio_id', 'codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'renglon' => $x['renglon'], 'antes' => $antes,
                                        'motivo' => 'Tenía el ID ' . $antes . ' (lo puso el sistema: no tenía carnet) y ahora trae su carnet ' . $carnet . ': se le cambia con «Revisar y cargar»'];
                        unset($nuevos[$c]);
                    } else {
                        $nuevos[$c]['de'] = $otra;
                        $cambiosId[] = ['renglon' => $x['renglon'], 'nombre' => $x['nombre'], 'antes' => $antes, 'ahora' => $carnet];
                    }
                    continue;
                }
                if ($pideReemplazo && count($enBase) === 1) {
                    $tomados[$otra] = true;
                    $nuevos[$c]['de'] = $otra;
                    $cambiosCarnet[] = ['renglon' => $x['renglon'], 'nombre' => $x['nombre'], 'antes' => Planta::textoCarnet((string)$existen[$otra]['codigo']),
                                        'ahora' => Planta::textoCarnet((string)$x['codigo'])];
                    continue;
                }
                if ($sustituir) continue;                                 // (sustituir) entra con su carnet; el ID de antes sale si el Excel no lo trae
                $problemas[] = ['renglon' => $x['renglon'], 'texto' => $x['codigo'] . ' · ' . $x['nombre'],
                                'motivo' => 'Ya está en la base con el ID ' . $existen[$otra]['codigo'] . ': no se carga para que no quede dos veces (si es la misma persona, ' .
                                            ($auxiliar ? 'avísale a Administración AVBA: le cambia el ID en «Personal y permisos»)' : 'cámbiale el ID en «Personal y permisos»)')]
                              + (($nr = $notaReq($otra, $x, $existen[$otra])) ? ['req' => $nr + ['de' => (string)$existen[$otra]['codigo']]] : []);
                $detenidosDe[$otra] = true;                               // (su renglón sí viene: no es «ya no viene»)
                unset($nuevos[$c]);
            }
        }
        // La planta con IDs fijos (CDU: el carnet ya está impreso con ese número): un ID de la base nunca cambia de persona. El
        // renglón que trae un ID que ya es de alguien con el nombre de OTRA persona no se carga; las correcciones del nombre sí
        // (correccionDeNombre). Con la copia automática de Drive va a la lista de lo que hay que revisar (la tarjeta lo enseña);
        // al revisar a mano, a los renglones que no se cargan. Si son muchos, ¿se recorrieron los números del Excel?
        // …salvo que quien revisa diga que ES LA MISMA PERSONA y sólo corrigieron su nombre (pedido del usuario: «Son la misma persona
        // solo corrigieron el nombre, no tengo manera de aprobarlo en la carga»; le corrigieron el nombre de pila y su inicial, y eso no
        // pasa por corrección de dedo): `misma_persona` [{c: la clave, antes: el nombre de la base, ahora: el del renglón}], lo que la revisión le enseñó
        // (`misma` de cada renglón detenido). Sólo vale si los dos nombres siguen siendo ésos: si la base o el archivo cambiaron entre la
        // revisión y la carga, el renglón se vuelve a detener. La copia automática de Drive nunca lo aprueba sola.
        $otraPersona = 0; $misma = []; $mismaPersona = [];
        $pm = $p['misma_persona'] ?? null;
        if (is_string($pm)) $pm = json_decode($pm, true);
        // (CDU) El auxiliar también lo aprueba (pedido del usuario, 14/12/2026: «Vamos a habilitar la aceptación de cambios en el perfil
        // auxiliar… si no coinciden los nombres y esa persona determina que son el mismo individuo, deberá poder aceptar ese cambio antes
        // de cargar la base»; antes se lo dejaba a Administración). Queda en «Últimas cargas de la base» con su nombre, «(auxiliar)», el
        // carnet y los dos nombres, así Administración lo revisa
        if (is_array($pm) && !$seguro) foreach (array_slice($pm, 0, 500) as $a) {
            if (is_array($a) && isset($a['c'], $a['antes'], $a['ahora']) && is_scalar($a['c']) && is_string($a['antes']) && is_string($a['ahora']))
                $misma[(string)$a['c']] = [$a['antes'], $a['ahora']];
        }
        if ($fijos && $existen) {
            foreach ($nuevos as $c => $x) {
                $e = $existen[$c] ?? null;
                if (!$e || $e['nombre'] === $x['nombre'] || self::correccionDeNombre((string)$e['nombre'], $x['nombre'])) continue;
                // (para ver si la hoja se reordenó cuenta también lo que quien revisa marcó «Es la misma persona»: con la hoja ordenada,
                // esa casilla pasaría cada carnet a otra persona)
                $kh = intdiv((int)$x['renglon'], self::HOJA_RENGLONES);
                $reordenHoja[$kh] = ($reordenHoja[$kh] ?? 0) + 1;
                $carnet = Planta::textoCarnet((string)$e['codigo']);
                if ($sustituir) continue;                                 // (sustituir) el Excel manda: ese carnet toma el nombre del renglón
                if (($misma[(string)$c] ?? null) === [(string)$e['nombre'], (string)$x['nombre']]) {
                    $mismaPersona[] = ['renglon' => $x['renglon'], 'carnet' => $carnet, 'antes' => (string)$e['nombre'], 'ahora' => (string)$x['nombre']];
                    continue;                                             // se carga: el nombre de ese carnet se corrige
                }
                $motivo = 'El ' . ($carnet !== (string)$e['codigo'] ? 'carnet ' . $carnet : 'ID ' . $e['codigo']) . ' ya es de ' . $e['nombre'] .
                          ' (su carnet ya está impreso) y este renglón trae a otra persona: no se carga, para que ese carnet no cambie de dueño. Si de verdad es otra persona, necesita su propio número';
                if ($seguro) $retenidos[] = ['tipo' => 'otra', 'codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'renglon' => $x['renglon'], 'antes' => (string)$e['nombre'], 'motivo' => $motivo];
                else $problemas[] = ['renglon' => $x['renglon'], 'texto' => $x['codigo'] . ' · ' . $x['nombre'], 'motivo' => $motivo,
                                     'misma' => ['c' => (string)$c, 'antes' => (string)$e['nombre'], 'ahora' => (string)$x['nombre'], 'carnet' => $carnet]]
                                   + (($nr = $notaReq((string)$c, $x, $e)) ? ['req' => $nr] : []);
                unset($nuevos[$c]);
                $otraPersona++;
            }
        }
        // (CDU, IDs fijos) ¿La hoja se ordenó o se le movieron renglones? Con REORDEN_MIN renglones o más que traen a una persona con
        // un carnet que no es el suyo (el suyo lo trae otra persona, o su carnet ya es de alguien más), sí: la revisión lo dice arriba
        // en rojo, el auxiliar no lo carga y la copia de Drive tampoco (bloqueoAuxiliar, CopiaDrive::procesar)
        $reorden = null;
        if ($fijos && array_sum($reordenHoja) >= self::REORDEN_MIN) {
            arsort($reordenHoja);
            $hojasR = [];
            foreach ($reordenHoja as $k => $n) $hojasR[] = ['hoja' => (string)($nombresHojas[$k] ?? ''), 'renglones' => $n];
            $reorden = ['renglones' => array_sum($reordenHoja), 'otro_numero' => $otroNumero, 'hojas' => $hojasR];
            $reorden['mensaje'] = self::textoReorden($reorden);
        }
        // (CDU, un Excel de varias hojas) Una hoja que trae las MISMAS personas que otra (el mismo carnet con el mismo nombre): se copió una
        // encima de la otra y la gente que debía venir en una de ellas no viene (15/12/2026: la hoja EMERSON del archivo del cliente llegó con
        // las 280 personas de PARO; con «Sustituir», toda la gente de EMERSON salía de la base). La revisión lo dice arriba en rojo (también el
        // resumen de «Sustituir»), el auxiliar no lo carga y la copia de Drive queda retenida (bloqueoAuxiliar, CopiaDrive::procesar)
        $hojasIguales = $auto ? self::hojasIguales($filasArchivo, $nombresHojas) : null;
        if ($sinId) {
            if ($aplicar && ($candado = $this->candadoIds()) === '')
                return ['status' => 'error', 'message' => 'En este momento se están poniendo otros IDs: inténtalo de nuevo.'] + $base;
            $conId = [];                                                  // lo del archivo que ya trae ID, por nombre
            foreach ($nuevos as $c => $x) $conId[self::letras($x['nombre'])] = (string)$c;
            $siguiente = $this->siguienteId();
            foreach ($nuevos as $c => $x) if (ctype_digit((string)$c)) $siguiente = max($siguiente, (int)$c + 1);
            $vistos = [];                                                 // nombre → clave que se le puso en este archivo
            // La copia automática no decide si el mismo nombre con otro puesto o empresa son dos personas: se aparta todo ese
            // nombre (si se cargara uno solo, al revisar el otro ya parecería la misma persona de la base)
            $dobles = [];
            if ($seguro) {
                $formas = [];
                foreach ($sinId as $x) $formas[self::letras($x['nombre'])][$x['empresa'] . '|' . $x['cargo']] = 1;
                foreach ($formas as $k => $f) if (count($f) > 1) $dobles[$k] = true;
            }
            foreach ($sinId as $x) {
                $k = self::letras($x['nombre']);
                if (isset($conId[$k])) {                                  // en otro renglón viene con su ID
                    $repetidos++;
                    // (CDU) …pero si trae OTRA empresa u otros requisitos, la revisión lo dice (no se carga como otra persona: se avisa)
                    $o = $nuevos[$conId[$k]];
                    $reqDistinto = is_array($x['req']) && is_array($o['req'] ?? null) && Requisitos::paraTelefono($x['req']) != Requisitos::paraTelefono($o['req']);
                    if (($x['empresa'] !== '' && Personal::claveEmpresa($x['empresa']) !== Personal::claveEmpresa($o['empresa'])) || $reqDistinto)
                        $ignorados[] = ['renglon' => $x['renglon'], 'nombre' => $x['nombre'], 'empresa' => $x['empresa'], 'con' => Planta::textoCarnet((string)$o['codigo']),
                                        'con_renglon' => $etiquetaRenglon((int)$o['renglon']), 'con_empresa' => $o['empresa'], 'otra_empresa' => $x['empresa'] !== '' && Personal::claveEmpresa($x['empresa']) !== Personal::claveEmpresa($o['empresa']),
                                        'color' => Requisitos::color($x['req'], $hoyR, $x['empresa']), 'con_color' => Requisitos::color($o['req'] ?? null, $hoyR, $o['empresa'])];
                    continue;
                }
                if (isset($dobles[$k])) {
                    $retenidos[] = ['tipo' => 'mismo', 'codigo' => '', 'nombre' => $x['nombre'], 'renglon' => $x['renglon'],
                                    'motivo' => 'Viene en varios renglones con distinto puesto o empresa (' . ($x['cargo'] !== '' ? $x['cargo'] : 'sin puesto') . '): ¿son personas distintas?'];
                    continue;
                }
                $enBase = array_keys($porNombre[$k] ?? []);
                if (count($enBase) > 1) {
                    foreach ($enBase as $o) $detenidosDe[(string)$o] = true;   // (su renglón sí viene: no es «ya no viene»)
                    $problemas[] = ['renglon' => $x['renglon'], 'motivo' => 'En la base hay ' . count($enBase) . ' personas con ese nombre: escribe su ID en el Excel', 'texto' => $x['nombre']];
                    continue;
                }
                if ($enBase) {                                            // ya está: conserva su ID (y se le actualiza puesto y empresa)
                    $c = (string)$enBase[0];
                    if (isset($nuevos[$c]) || isset($tomados[$c])) { $repetidos++; continue; }   // (o ese ID pasa a su carnet en otro renglón)
                    $nuevos[$c] = ['clave' => $c, 'codigo' => (string)$existen[$c]['codigo'], 'nombre' => $x['nombre'], 'empresa' => $x['empresa'],
                                   'cargo' => $x['cargo'], 'renglon' => $x['renglon'], 'req' => $x['req'], 'ce' => $x['ce'], 'cc' => $x['cc']];
                    $porNombreBase++;
                    continue;
                }
                if (isset($vistos[$k])) {                                 // el mismo nombre otra vez en el archivo
                    $a = $nuevos[$vistos[$k]];
                    if ($a['empresa'] === $x['empresa'] && $a['cargo'] === $x['cargo']) { $repetidos++; continue; }   // el mismo renglón dos veces
                    $homonimos[] = ['renglon' => $x['renglon'], 'nombre' => $x['nombre'], 'otro' => $a['codigo']];  // otra persona: su propio ID
                }
                if ($seguro && $existen) {                                // ¿la misma persona de la base escrita distinto? Antes de darle ID
                    $parecida = null;
                    foreach ($existen as $e) if (self::nombreParecido($x['nombre'], (string)$e['nombre'])) { $parecida = $e; break; }
                    if ($parecida) {
                        $retenidos[] = ['tipo' => 'parecido', 'codigo' => '', 'nombre' => $x['nombre'], 'renglon' => $x['renglon'],
                                        'motivo' => 'Se parece a ' . $parecida['nombre'] . ' (' . $parecida['codigo'] . ') de la base: ¿es la misma persona?'];
                        continue;
                    }
                }
                while (isset($nuevos[(string)$siguiente]) || isset($existen[(string)$siguiente])) $siguiente++;
                if ($siguiente > self::idTope()) { $problemas[] = ['renglon' => $x['renglon'], 'motivo' => 'Ya no quedan IDs de 5 números libres', 'texto' => $x['nombre']]; continue; }
                $c = (string)$siguiente++;
                $codigo = self::idMostrado($c);
                $nuevos[ControlAccesos::claveId($codigo)] = ['clave' => ControlAccesos::claveId($codigo), 'codigo' => $codigo, 'nombre' => $x['nombre'],
                                                              'empresa' => $x['empresa'], 'cargo' => $x['cargo'], 'renglon' => $x['renglon'], 'asignado' => true,
                                                              'req' => $x['req'], 'ce' => $x['ce'], 'cc' => $x['cc']];
                $vistos[$k] = ControlAccesos::claveId($codigo);
                $asignados[] = $codigo;
                // ¿Se parece a alguien de la base? Puede ser la misma persona escrita distinto: se avisa para revisarlo
                if ($existen && count($parecidos) < 30) {
                    foreach ($existen as $e) {
                        if (!self::nombreParecido($x['nombre'], (string)$e['nombre'])) continue;
                        $parecidos[] = ['codigo' => $codigo, 'nombre' => $x['nombre'], 'renglon' => $x['renglon'], 'base_codigo' => (string)$e['codigo'], 'base_nombre' => (string)$e['nombre']];
                        break;
                    }
                }
            }
        }
        // ── (CDU, regla ingreso.exentas) Un cambio de EMPRESA hacia o desde una exenta (AVBA) de quien ya está en la base ──
        // El personal de una empresa exenta entra en verde aunque le falte algo, también sin IMSS ni SUA (cuidado 28), y es «personal de
        // AVBA» para el tablero y la asistencia: pasar a alguien a «AVBA INSPECTIONS» le quitaría la ruta crítica sin que nadie lo vea
        // (revisión). El auxiliar no lo carga (el renglón no se carga y dice por qué) y la copia automática de Drive lo deja para revisar;
        // Administración AVBA y el administrador de la planta, como siempre (la revisión lo enseña en «Con cambios»)
        $cambiaExenta = function (array $e, array $x): array {
            $ahora = ($x['empresa'] !== '' || !empty($x['ce'])) ? (string)$x['empresa'] : (string)$e['empresa'];
            $ea = Requisitos::exentaDe((string)$e['empresa']); $en = Requisitos::exentaDe($ahora);
            return ($ea !== '') === ($en !== '') ? [] : [$ea, $en, $ahora];
        };
        if ($ingreso && ($auxiliar || $seguro) && !empty(Requisitos::reglas()['exentas'])) foreach ($nuevos as $c => $x) {
            $de = $existen[$c] ?? null; $clE = (string)$c;
            if (!$de && !empty($x['de'])) { $de = $existen[$x['de']] ?? null; $clE = (string)$x['de']; }
            if (!$de || !($ce = $cambiaExenta($de, $x))) continue;
            [$ea, $en, $ahora] = $ce;
            $motivo = 'Cambia de empresa: ' . ($de['empresa'] !== '' ? $de['empresa'] : '(vacía)') . ' → ' . ($ahora !== '' ? $ahora : '(vacía)') . ' (' .
                      ($en !== '' ? 'pasaría a ser personal de ' . $en . ': entra en verde aunque le falte algo, también sin IMSS ni SUA'
                                  : 'dejaría de ser personal de ' . $ea . ': se le revisarían sus requisitos') . ')';
            if ($seguro) $retenidos[] = ['tipo' => 'exenta', 'codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'renglon' => $x['renglon'], 'antes' => (string)$de['empresa'],
                                         'motivo' => $motivo . ': se carga con «Revisar y cargar»'];
            else $problemas[] = ['renglon' => $x['renglon'], 'texto' => $x['codigo'] . ' · ' . $x['nombre'],
                                 'motivo' => $motivo . ': no se carga; este cambio lo carga Administración AVBA o el administrador de la planta']
                               + (($nr = $notaReq($clE, $x, $de)) ? ['req' => $nr] : []);
            $detenidosDe[$clE] = true;                                    // (su renglón sí viene: no es «ya no viene»)
            if (!empty($x['de'])) $cambiosId = array_values(array_filter($cambiosId, fn($m) => $m['renglon'] !== $x['renglon']));
            unset($nuevos[$c]);
        }
        // ── (CDU, la base de ingreso) QUIÉN YA NO VIENE en este archivo ──
        // Pedido del usuario: «al subir un archivo de ese estilo se actualicen cada una de las celdas con la última información». Quien
        // está en la base, tiene requisitos (vino de la base de ingreso: no los agregados a mano ni «Darles credencial») y no viene en el
        // archivo conservaba en silencio lo de la última versión en que vino. Casi siempre es LA MISMA PERSONA que el Excel trae ahora con
        // OTRO carnet (el cliente vació su renglón, o un ID del sistema 100xx cuyo nombre viene escrito distinto): se sugiere su renglón
        // (correccionDeNombre, o la misma empresa con las mismas palabras salvo una casi igual) y quien revisa lo aprueba (`misma_que`
        // [{c, de, antes, ahora}]): el carnet viejo queda LIGADO a ese renglón (tabla personal_alias) y en esta carga y en las siguientes
        // toma su empresa, su cargo y sus requisitos; conserva su nombre, su fotografía, sus permisos y su historial (un ID del sistema se
        // queda: puede haber QR impresos con él). La liga sólo vale mientras los dos nombres sigan siendo los aprobados (como «Es la misma
        // persona»); la copia de Drive nunca aprueba sola (sí usa las ligas ya aprobadas). `quitar_liga` [c]: deshacerla.
        // A los demás se les marca «no viene en la última base de ingreso» (nv; la caseta lo avisa en amarillo) si el archivo es la base
        // completa (todas sus hojas leídas, no más viejo que el último que se cargó) y son pocos (≤ max(10, 5 % de quienes tienen
        // requisitos)); si son más, sólo si Administración AVBA lo pide (`marcar_no_vienen`). La marca se quita sola cuando vuelve a venir.
        $porAlias = []; $ligados = []; $yaNoVienen = []; $altaAlias = []; $quitarAlias = []; $marcarNv = []; $noVienen = null;
        $dosCarnets = []; $posibles = [];
        // (ATC) también con la fecha límite del IMSS: varias personas suben el registro y una copia vieja regresaría las fechas ya renovadas
        $conFechaExcel = ($colsReqTodas && Planta::sharepoint()) || $limCol >= 0;
        $fechaExcel = $conFechaExcel ? self::fechaDelExcel($this->pdo, $guardado) : [];
        // Las hojas de la lista del personal que trae este archivo y las que traía la última base de ingreso que se cargó y éste no trae
        // (revisión: un Excel sin la hoja EMERSON contaba como la base completa y su gente quedaba «no viene»)
        // (una hoja con sus títulos pero sin nadie —p. ej. la hoja TEMPORAL que el cliente preparó el 14/12/2026, sólo con los números del
        // carnet— no se anota como parte de la base: si después la quita, no «falta»; si ya estaba anotada, basta con que venga)
        $hojasVistas = $otrasHojas ? array_values(array_map(fn($h) => (string)$h['nombre'], array_filter($hojas, fn($h) => !empty($h['leida'])))) : [$nombreHoja];
        $hojasLeidas = $otrasHojas ? array_values(array_map(fn($h) => (string)$h['nombre'], array_filter($hojas, fn($h) => !empty($h['leida']) && (int)($h['personas'] ?? 1) > 0))) : [$nombreHoja];
        $hojasLeidas = array_values(array_filter($hojasLeidas, fn($h) => $h !== ''));
        $hojasFaltan = []; $antesH = [];
        if ($ingreso) {
            $st = $this->pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = 'ingreso_hojas'");
            $st->execute();
            $antesH = array_values(array_filter(explode("\n", (string)($st->fetchColumn() ?: '')), fn($h) => trim($h) !== ''));
            $aqui = array_map(fn($h) => mb_strtoupper(trim($h), 'UTF-8'), array_filter($hojasVistas, fn($h) => $h !== ''));
            foreach ($antesH as $h) if (!in_array(mb_strtoupper(trim($h), 'UTF-8'), $aqui, true)) $hojasFaltan[] = $h;
        }
        // (CDU, la base de ingreso) la empresa o el cargo VACÍOS en el Excel dejan vacío el dato cuando la hoja trae esa columna (ver abajo)
        $define = fn(array $x, string $k): bool => $x[$k] !== '' || ($ingreso && !empty($x[$k === 'empresa' ? 'ce' : 'cc']));
        // (CDU, cuidado 48) UNA COPIA ATRASADA DEL EXCEL NO REGRESA LO MÁS NUEVO. Pedido del usuario (19/12/2026): «aunque él siga trabajando
        // en su misma base, intente subir y sí le deje… pero no borre las actualizaciones que ya tenemos». Cada carga anota el valor que
        // reemplazó en cada celda (HistorialCeldas); la celda de este archivo que trae un valor que ya fue reemplazado viene de una copia
        // atrasada: se queda lo que ya está. Un valor que nunca se había visto es un cambio de verdad y se carga. Administración AVBA puede
        // pedir que una persona tome lo del Excel (`regresar` [clave]: lo regresa). «Sustituir toda la base» no junta nada (el Excel manda):
        // sólo lo avisa. `$atrasoDesde`: cuándo se reemplazó el primero de esos valores (la copia es de antes de esa hora)
        $fusion = []; $fusionQ = []; $regresar = []; $seQuedanBase = []; $noConoce = []; $evidencia = []; $Fh = [];
        $quienCarga = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        $sembrar = !empty($p['__sembrar']) && PHP_SAPI === 'cli';         // sólo desde la terminal del servidor (api/sembrar_historial.php)
        if ($ingreso) {
            $rg = $p['regresar'] ?? null;
            if (is_string($rg)) $rg = json_decode($rg, true);
            if (is_array($rg) && ($usr['rol'] ?? '') === 'ADMIN' && !$auxiliar && !$seguro) foreach (array_slice($rg, 0, 2000) as $c) if (is_scalar($c)) $regresar[(string)$c] = true;
            // Lo que trae el archivo de cada persona que ya estaba y lo de ahora (sus celdas)
            $pares = []; $qnH = [];
            foreach ($nuevos as $c => $x) {
                $c = (string)$c;
                if (!empty($x['de']) || !isset($existen[$c])) continue;
                $e = $existen[$c];
                $qnH[$c] = is_array($x['req'] ?? null) ? Requisitos::conAntes($x['req'], $guardReq[$c] ?? null, $refReq) : null;
                $perN = []; foreach (HistorialCeldas::PERSONA as $k) if ($k === 'nombre' || $define($x, $k)) $perN[$k] = (string)$x[$k];
                $perA = array_intersect_key(['nombre' => (string)$e['nombre'], 'empresa' => (string)$e['empresa'], 'cargo' => (string)$e['cargo']], $perN);
                $pares[$c] = [HistorialCeldas::campos($perN, $qnH[$c]), HistorialCeldas::campos($perA, $qnH[$c] === null ? null : ($guardReq[$c] ?? null))];
            }
            // …y quienes están en la base (con requisitos) y no vienen
            $fueraH = [];
            $deH = []; foreach ($nuevos as $x) if (!empty($x['de'])) $deH[(string)$x['de']] = true;
            foreach ($existen as $c => $_) {
                $c = (string)$c;
                if (isset($nuevos[$c]) || !isset($guardReq[$c]) || isset($enArchivo[$c]) || isset($deH[$c]) || isset($detenidosDe[$c]) || isset($tomados[$c])) continue;
                $fueraH[] = $c;
            }
            if ($sembrar) {
                $hora = $guardado && strtotime((string)$guardado) < ControlAccesos::ahora() ? (string)$guardado : date('Y-m-d H:i:s', ControlAccesos::ahora() - 60);
                return ['status' => 'ok', 'hora' => $hora, 'sembrado' => HistorialCeldas::sembrar($this->pdo, $pares, $fueraH, $hora, (string)($p['__por'] ?? 'UNA CARGA ANTERIOR'))];
            }
            $Fh = HistorialCeldas::filas($this->pdo, array_keys($existen));
            $evidencia = HistorialCeldas::evidencia($pares, $fueraH, $Fh);
            foreach ($evidencia as $t => $ev) if (!HistorialCeldas::conoce($ev, $quienCarga)) $noConoce[(string)$t] = true;
            if ($noConoce) foreach ($pares as $c => $_) {
                $f = HistorialCeldas::fusionar($nuevos[$c], $qnH[$c], $existen[$c], $guardReq[$c] ?? null, $Fh[$c] ?? [], $noConoce, $define);
                if (!$f['campos']) continue;
                $fusion[$c] = $f + ['q_excel' => $qnH[$c], 'x_excel' => $nuevos[$c]];
                if (!$sustituir && !isset($regresar[$c])) { $nuevos[$c] = $f['x']; $fusionQ[$c] = $f['q']; }
            }
        }
        if ($ingreso) {
            $ligas = $sustituir ? [] : self::ligas($this->pdo);           // (sustituir) empezar de cero: ningún carnet viejo toma los datos de otro renglón
            $aprob = []; $quitarL = [];
            if (!$seguro && !$sustituir) {
                $mq = $p['misma_que'] ?? null;
                if (is_string($mq)) $mq = json_decode($mq, true);
                if (is_array($mq)) foreach (array_slice($mq, 0, 500) as $a)
                    if (is_array($a) && isset($a['c'], $a['de'], $a['antes'], $a['ahora']) && is_scalar($a['c']) && is_scalar($a['de']) && is_string($a['antes']) && is_string($a['ahora']))
                        $aprob[(string)$a['c']] = [(string)$a['de'], $a['antes'], $a['ahora']];
                $ql = $p['quitar_liga'] ?? null;
                if (is_string($ql)) $ql = json_decode($ql, true);
                if (is_array($ql)) foreach (array_slice($ql, 0, 500) as $c) if (is_scalar($c)) $quitarL[(string)$c] = true;
            }
            $movidosDe = [];
            foreach ($nuevos as $x) if (!empty($x['de'])) $movidosDe[(string)$x['de']] = true;
            $palabras = fn(string $s): array => array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z]+/', ' ',
                strtr(mb_strtoupper($s, 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'Ñ' => 'N']))), fn($w) => strlen($w) >= 3));
            $casi = function (array $e, array $x) use ($palabras): bool {         // la misma empresa, las mismas palabras salvo una casi igual
                $ea = self::claveEmpresa((string)$e['empresa']);
                if ($ea === '' || $ea !== self::claveEmpresa((string)$x['empresa'])) return false;
                $pa = $palabras((string)$e['nombre']); $pb = $palabras((string)$x['nombre']);
                if (count($pa) !== count($pb) || count($pa) < 3) return false;
                $ra = array_values(array_diff($pa, $pb)); $rb = array_values(array_diff($pb, $pa));
                return count($ra) === 1 && count($rb) === 1 && levenshtein($ra[0], $rb[0]) <= 2;
            };
            // Un renglón del archivo como lo enseña la revisión (con la aprobación que le toca a ese carnet viejo)
            $ficha = function (string $d, string $c, array $e) use (&$nuevos, &$guardReq, $hoyR, $refReq): array {
                $x = $nuevos[$d];
                $q = is_array($x['req'] ?? null) ? Requisitos::conAntes($x['req'], $guardReq[$d] ?? null, $refReq) : null;
                return ['c' => $d, 'codigo' => (string)$x['codigo'], 'carnet' => Planta::textoCarnet((string)$x['codigo']), 'nombre' => (string)$x['nombre'],
                        'empresa' => (string)$x['empresa'], 'renglon' => $x['renglon'], 'color' => Requisitos::color($q, $hoyR, (string)$x['empresa']),
                        'misma' => ['c' => $c, 'de' => $d, 'antes' => (string)$e['nombre'], 'ahora' => (string)$x['nombre']]];
            };
            $deAlias = fn(string $c, array $e, array $x): array => ['clave' => $c, 'codigo' => (string)$e['codigo'], 'nombre' => (string)$e['nombre'],
                'empresa' => $x['empresa'], 'cargo' => $x['cargo'], 'ce' => $x['ce'] ?? false, 'cc' => $x['cc'] ?? false, 'renglon' => $x['renglon'],
                'req' => $x['req'] ?? null, 'alias' => (string)$x['clave']];
            $conReq = 0; $lista = [];
            foreach ($existen as $c => $e) {
                $c = (string)$c;
                if (!isset($guardReq[$c])) continue;
                $conReq++;
                if (isset($enArchivo[$c]) || isset($nuevos[$c]) || isset($movidosDe[$c]) || isset($detenidosDe[$c]) || isset($tomados[$c])) continue;
                // (cuidado 48) lo agregó alguien más después de esta copia (o hace poco, con otra cuenta): se queda sin la marca
                $en = $Fh[$c][HistorialCeldas::BASE] ?? null;
                if ($en && !$sustituir && $en['h'] === HistorialCeldas::huella('1') && isset($noConoce[(string)$en['desde']])) {
                    $seQuedanBase[] = ['carnet' => Planta::textoCarnet((string)$e['codigo']), 'nombre' => (string)$e['nombre'], 'por' => $en['por'], 'cuando' => $en['desde']];
                    continue;
                }
                $lista[$c] = $e;
            }
            $n = 0;
            foreach ($lista as $c => $e) {
                $c = (string)$c; $n++;
                $q = $guardReq[$c];
                $fila = ['c' => $c, 'codigo' => (string)$e['codigo'], 'carnet' => Planta::textoCarnet((string)$e['codigo']), 'nombre' => (string)$e['nombre'],
                         'empresa' => (string)$e['empresa'], 'color' => Requisitos::color($q, $hoyR, (string)$e['empresa']),
                         'por' => Requisitos::porQue($q, $hoyR, (string)$e['empresa']), 'marcado' => (string)($q['nv'] ?? '')];
                $al = $ligas[$c] ?? null;
                if ($al && !isset($quitarL[$c]) && !isset($aprob[$c])) {
                    $d = (string)$al['de_clave'];
                    $x = $nuevos[$d] ?? null;
                    if ($x && empty($x['de']) && (string)$al['nombre'] === (string)$e['nombre'] && (string)$al['nombre_de'] === (string)$x['nombre']) {
                        $porAlias[$c] = $deAlias($c, $e, $x);
                        $ligados[] = $fila + ['con' => $ficha($d, $c, $e), 'nueva' => false, 'desde' => (string)$al['creado'], 'por_quien' => (string)$al['creado_por']];
                        continue;
                    }
                    // la liga ya no vale: cambió uno de los nombres (o su renglón ya no viene, o no se carga): se vuelve a revisar
                    $fila['liga_vieja'] = ['carnet' => Planta::textoCarnet((string)$al['codigo_de']), 'nombre' => (string)$al['nombre_de']];
                }
                if ($al && isset($quitarL[$c])) { $fila['se_quita'] = true; $quitarAlias[$c] = true; }
                // ¿Viene con otro carnet? (sólo los primeros 300: un archivo que no es la base completa no tarda de más)
                $cands = [];
                if ($n <= 300) foreach ($nuevos as $d => $x) {
                    $d = (string)$d;
                    if ($d === $c || !empty($x['de']) || !empty($x['asignado'])) continue;
                    if (self::correccionDeNombre((string)$e['nombre'], (string)$x['nombre']) || $casi($e, $x)) $cands[] = $d;
                }
                $fila['parece'] = array_map(fn($d) => $ficha($d, $c, $e), array_slice($cands, 0, 3));
                $ap = $aprob[$c] ?? null;
                if ($ap && in_array($ap[0], $cands, true) && $ap[1] === (string)$e['nombre'] && $ap[2] === (string)$nuevos[$ap[0]]['nombre']) {
                    $porAlias[$c] = $deAlias($c, $e, $nuevos[$ap[0]]);
                    $altaAlias[$c] = ['clave' => $c, 'codigo' => (string)$e['codigo'], 'nombre' => (string)$e['nombre'],
                                      'de_clave' => $ap[0], 'codigo_de' => (string)$nuevos[$ap[0]]['codigo'], 'nombre_de' => (string)$nuevos[$ap[0]]['nombre']];
                    unset($fila['se_quita']);
                    $ligados[] = $fila + ['con' => $ficha($ap[0], $c, $e), 'nueva' => true];
                    continue;
                }
                $yaNoVienen[] = $fila;
            }
            foreach ($quitarL as $c => $_) if (isset($ligas[$c]) && !isset($altaAlias[$c])) $quitarAlias[$c] = true;
            // (regla ingreso.exentas) con el auxiliar o la copia de Drive, el carnet viejo ligado tampoco pasa a (ni deja) una empresa exenta
            // por su renglón: conserva su empresa (ver arriba, $cambiaExenta)
            if ($auxiliar || $seguro) foreach ($porAlias as $c => $a) if (isset($existen[$c]) && $cambiaExenta($existen[$c], $a)) {
                $porAlias[$c]['empresa'] = (string)$existen[$c]['empresa']; $porAlias[$c]['ce'] = false;
            }
            // ¿Se marcan «no viene en la última base»? Sólo con la base completa y si son pocos (o si Administración lo pide)
            if ($yaNoVienen) {
                $sinLeer = array_values(array_filter($hojas, fn($h) => empty($h['leida'])));
                $viejo = !empty($fechaExcel['excel_mas_viejo']);
                $completa = !$sinLeer && !$viejo && !$hojasFaltan;
                $limite = max(10, (int)floor($conReq * 0.05));
                $porMarcar = array_values(array_filter($yaNoVienen, fn($f) => $f['marcado'] === ''));
                $solos = $completa && count($yaNoVienen) <= $limite;
                $admin = ($usr['rol'] ?? '') === 'ADMIN';
                $pedido = !$seguro && $admin && !empty($p['marcar_no_vienen']);
                $seMarcan = $completa && ($solos || $pedido);
                $noVienen = ['total' => count($yaNoVienen), 'limite' => $limite, 'con_requisitos' => $conReq, 'completa' => $completa, 'solos' => $solos,
                             'se_marcan' => $seMarcan, 'por_marcar' => count($porMarcar), 'ya_marcados' => count($yaNoVienen) - count($porMarcar),
                             'puede_pedir' => $completa && !$solos && $admin && !$seguro, 'pedido' => $pedido,
                             'motivo' => $viejo ? 'el archivo es más viejo que el último que se cargó'
                                       : ($hojasFaltan ? 'no trae ' . (count($hojasFaltan) === 1 ? 'la hoja ' : 'las hojas ') . implode(', ', array_map(fn($h) => '«' . $h . '»', $hojasFaltan))
                                                         . ', que traía la última base que se cargó'
                                       : ($sinLeer ? 'no se leyeron todas sus hojas (' . implode(', ', array_map(fn($h) => '«' . $h['nombre'] . '»', $sinLeer)) . ')' : ''))];
                $fechaNv = $refReq ?: $hoyR;
                if ($seMarcan) foreach ($porMarcar as $f) $marcarNv[$f['c']] = [$f['codigo'], $guardReq[$f['c']] + ['nv' => $fechaNv]];
                foreach ($yaNoVienen as &$f) if (isset($marcarNv[$f['c']])) $f['queda'] = Requisitos::color($marcarNv[$f['c']][1], $hoyR, $f['empresa']);
                unset($f);
            }
            // La MISMA PERSONA con dos carnets dentro del archivo: cada carnet se carga con los datos de su renglón y, según cuál traiga,
            // la caseta puede dar otro color. Con el mismo nombre (sólo letras) y, aparte, los «posibles»: la corrección del nombre
            // (correccionDeNombre) dentro de la misma empresa (pueden ser dos personas: sólo se avisa)
            $grupos = [];
            foreach ($filasArchivo as $f) if ($f['codigo'] !== '') $grupos[self::letras($f['nombre'])][$f['codigo']] = $f;
            $colorF = fn(array $f): array => ['carnet' => Planta::textoCarnet($f['codigo']), 'renglon' => $f['renglon'], 'empresa' => $f['empresa'],
                                              'color' => Requisitos::color($f['req'], $hoyR, $f['empresa']), 'por' => Requisitos::porQue($f['req'], $hoyR, $f['empresa'])];
            $porEmp = [];
            foreach ($grupos as $g) {
                $l = array_values($g);
                $porEmp[self::claveEmpresa($l[0]['empresa'])][] = $l[0];
                if (count($l) < 2) continue;
                $distintos = count(array_unique(array_map(fn($f) => json_encode([is_array($f['req']) ? Requisitos::paraTelefono($f['req']) : null, self::claveEmpresa($f['empresa'])]), $l))) > 1;
                $dosCarnets[] = ['nombre' => $l[0]['nombre'], 'distintos' => $distintos, 'carnets' => array_map($colorF, $l)];
            }
            foreach ($porEmp as $emp => $l) {
                if ($emp === '' || count($posibles) >= 30) continue;
                for ($i = 0; $i < count($l); $i++) for ($j = $i + 1; $j < count($l); $j++) {
                    if (count($posibles) >= 30) break 2;
                    if (self::correccionDeNombre($l[$i]['nombre'], $l[$j]['nombre']))
                        $posibles[] = ['nombres' => [$l[$i]['nombre'], $l[$j]['nombre']], 'carnets' => [$colorF($l[$i]), $colorF($l[$j])]];
                }
            }
        }
        // (CDU, la base de ingreso; sólo Administración AVBA) «Reemplazar la base con este Excel» (pedido del usuario, después de cargar
        // una hoja ordenada: «se me ocurre hacer una sustitución completa de la información por esta nueva base, sin perder registros y
        // todo, solo la información»): quien está en la base y no viene en el archivo SALE de la base (su renglón y sus requisitos); sus
        // entradas y salidas, su fotografía, sus permisos, su veto, sus incidencias y su liga de la asistencia SE QUEDAN (van por su ID: si
        // vuelve en otro Excel, los recupera). `reemplazar` 1 y `quitar` {clave: true | false} (lo que quien revisa cambió de lo propuesto:
        // quien tiene requisitos —vino de una base de ingreso— se quita y quien no —agregado a mano o por la asistencia— se queda). No sale quien
        // el archivo trae aunque su renglón no se cargue, quien se cambia del ID del sistema a su carnet ni un carnet ligado. Sólo con la
        // base completa (todas sus hojas, no más vieja que la última) y sin la hoja ordenada; a lo más REEMPLAZO_MAX o el 25 % de la base.
        $reemplazo = null; $quitarRepl = [];
        if ($pideReemplazo) {
            $elegidos = [];
            $qp = $p['quitar'] ?? null;
            if (is_string($qp)) $qp = json_decode($qp, true);
            // (lo que quien revisa cambió de lo propuesto: {clave: true se quita | false se queda}; lo demás, lo propuesto)
            if (is_array($qp)) { $elegidos = []; foreach (array_slice($qp, 0, 5000, true) as $c => $v) if (is_scalar($v)) $elegidos[(string)$c] = (bool)$v; }
            $cand = [];
            foreach ($existen as $c => $e) {
                $c = (string)$c;
                if (isset($enArchivo[$c]) || isset($nuevos[$c]) || isset($movidosDe[$c]) || isset($detenidosDe[$c]) || isset($tomados[$c]) || isset($porAlias[$c])) continue;
                $cand[$c] = $e;
            }
            // Lo que se sabe de cada quien (para que quien revisa decida): su nombre en el archivo con otro carnet, cuándo pasó por la
            // caseta (60 días), su fotografía, sus permisos, su veto, su liga de la asistencia y si vino de una base de ingreso
            $porLetras = [];
            foreach ($filasArchivo as $f) if ($f['codigo'] !== '') $porLetras[self::letras($f['nombre'])][] = $f;
            $cuenta1 = function (string $sql, array $args = []) use ($cand): array {
                $r = [];
                if (!$cand) return $r;
                try {
                    $st = $this->pdo->prepare($sql); $st->execute($args);
                    foreach ($st->fetchAll(PDO::FETCH_NUM) as [$k, $v]) { $k = (string)$k; if (isset($cand[$k])) $r[$k] = $v; }
                } catch (\Throwable $e) { /* (una tabla que todavía no existe: nada que avisar) */ }
                return $r;
            };
            $desde60 = date('Y-m-d', ControlAccesos::ahora() - 60 * 86400);
            $ultima = $cuenta1("SELECT TRIM(LEADING '0' FROM codigo) k, MAX(capturado) FROM accesos_registros WHERE fecha >= ? AND codigo <> '' GROUP BY k", [$desde60]);
            $fotos = $cuenta1("SELECT clave, COUNT(*) FROM personal_fotos WHERE vigente = 1 GROUP BY clave");
            $perms = $cuenta1("SELECT clave, COUNT(*) FROM personal_permisos WHERE activo = 1 GROUP BY clave");
            $vetos = $cuenta1("SELECT clave, COUNT(*) FROM personal_vetos WHERE vigente = 1 GROUP BY clave");
            $asis = $cuenta1("SELECT clave, COUNT(*) FROM asis_credenciales WHERE vigente = 1 GROUP BY clave");
            $idsSistema = (int)Planta::ids()['desde'];
            $personas = [];
            foreach ($cand as $c => $e) {
                $c = (string)$c; $avisos = [];
                foreach ($porLetras[self::letras((string)$e['nombre'])] ?? [] as $f) if (ControlAccesos::claveId($f['codigo']) !== $c) {
                    $avisos[] = ['t' => 'repetido', 'x' => 'Su nombre viene en el Excel con el carnet ' . Planta::textoCarnet($f['codigo']) . ' (renglón ' . $etiquetaRenglon((int)$f['renglon']) . ')'];
                    break;
                }
                if (!isset($guardReq[$c])) $avisos[] = ['t' => 'mano', 'x' => 'No venía en la base de ingreso (se agregó a mano o desde la asistencia)'];
                elseif ($idsSistema && ctype_digit($c) && (int)$c >= (int)$idsSistema) $avisos[] = ['t' => 'sistema', 'x' => 'Su ID lo puso el sistema (no trae carnet)'];
                if (isset($ultima[$c])) $avisos[] = ['t' => 'entro', 'x' => 'Pasó por la caseta el ' . self::fechaCorta((string)$ultima[$c])];
                if (isset($fotos[$c])) $avisos[] = ['t' => 'foto', 'x' => 'Tiene fotografía'];
                if (isset($perms[$c])) $avisos[] = ['t' => 'permisos', 'x' => (int)$perms[$c] === 1 ? 'Tiene 1 permiso' : 'Tiene ' . (int)$perms[$c] . ' permisos'];
                if (isset($vetos[$c])) $avisos[] = ['t' => 'veto', 'x' => 'Está vetado'];
                if (isset($asis[$c])) $avisos[] = ['t' => 'asistencia', 'x' => 'Su credencial cuenta su asistencia (Control de asistencia)'];
                $porOmision = isset($guardReq[$c]);
                $quitar = $sustituir || ($elegidos[$c] ?? $porOmision);    // (sustituir) quien no viene sale, también quien se agregó a mano
                if ($quitar) $quitarRepl[$c] = (string)$e['codigo'];
                $personas[] = ['c' => $c, 'codigo' => (string)$e['codigo'], 'carnet' => Planta::textoCarnet((string)$e['codigo']), 'nombre' => (string)$e['nombre'],
                               'empresa' => (string)$e['empresa'], 'avisos' => $avisos, 'quitar' => $quitar, 'por_omision' => $porOmision];
            }
            // Primero los repetidos (el caso de la hoja ordenada), luego los que se quitan y al final los que se quedan
            $peso = fn($x) => ($x['avisos'] && $x['avisos'][0]['t'] === 'repetido' ? 0 : 2) + ($x['quitar'] ? 0 : 1);
            usort($personas, fn($a, $b) => [$peso($a), $a['codigo']] <=> [$peso($b), $b['codigo']]);
            $sinLeerR = array_values(array_filter($hojas, fn($h) => empty($h['leida'])));
            $limiteR = max(self::REEMPLAZO_MAX, (int)floor(count($existen) * 0.25));
            $bloqueoR = '';
            if (!empty($fechaExcel['excel_mas_viejo'])) $bloqueoR = 'Este archivo es más viejo que el último que se cargó: no se puede reemplazar la base con él.';
            elseif ($hojasFaltan) $bloqueoR = 'Al archivo le falta ' . (count($hojasFaltan) === 1 ? 'la hoja ' : 'las hojas ') . implode(', ', array_map(fn($h) => '«' . $h . '»', $hojasFaltan))
                . ', que traía la última base que se cargó: no es la base completa (su gente saldría de la base).';
            elseif ($sinLeerR) $bloqueoR = 'No se leyeron todas sus hojas (' . implode(', ', array_map(fn($h) => '«' . $h['nombre'] . '»', $sinLeerR)) . '): no es la base completa.';
            elseif ($reorden) $bloqueoR = 'La hoja parece ordenada o con renglones movidos (ver el aviso rojo de arriba): no se puede reemplazar la base con este archivo.';
            elseif (count($quitarRepl) > $limiteR) $bloqueoR = 'Saldrían ' . count($quitarRepl) . ' personas de la base (más de ' . $limiteR . '): ¿es la base completa? Revisa el archivo.';
            // (sustituir) nada lo detiene (el resumen lo avisa) y todas las ligas se sueltan
            if ($sustituir) { $bloqueoR = ''; foreach (self::ligas($this->pdo) as $cl => $_) $quitarAlias[(string)$cl] = true; }
            $reemplazo = ['total' => count($personas), 'quitan' => count($quitarRepl), 'limite' => $limiteR, 'bloqueo' => $bloqueoR,
                          'personas' => array_slice($personas, 0, 2000), 'cambian_carnet' => $conHoja($cambiosCarnet)];
            if ($bloqueoR !== '') $quitarRepl = [];
            // quien sale de la base no se marca «no viene» (no queda nada que marcar)
            foreach ($quitarRepl as $c => $_) unset($marcarNv[$c]);
        }
        usort($problemas, fn($a, $b) => $a['renglon'] <=> $b['renglon']);
        // Qué pasaría con cada uno
        $cuenta = ['nuevos' => 0, 'cambian' => 0, 'iguales' => 0];
        $cambios = [];
        // (CDU, la base de ingreso) la última información: una empresa o un cargo VACÍOS en el Excel dejan vacío el dato, cuando la hoja
        // trae esa columna (ce / cc); si la hoja no la tiene, no se toca. En lo demás (ATC, una lista sin requisitos), como siempre: un
        // dato vacío no borra el de antes
        $esIgual = fn(array $e, array $x): bool => $e['nombre'] === $x['nombre'] && $e['codigo'] === $x['codigo']
            && (!$define($x, 'empresa') || $e['empresa'] === $x['empresa']) && (!$define($x, 'cargo') || $e['cargo'] === $x['cargo']);
        foreach ($nuevos as $c => $x) {
            $e = $existen[$c] ?? (!empty($x['de']) ? ($existen[$x['de']] ?? null) : null);   // (CDU) a quien se le cambia el ID: el de antes
            if (!$e) { $cuenta['nuevos']++; continue; }
            if ($esIgual($e, $x)) { $cuenta['iguales']++; continue; }
            $cuenta['cambian']++;
            if (count($cambios) < 30) {
                $que = [];
                if ($e['codigo'] !== $x['codigo']) $que[] = 'ID: ' . $e['codigo'] . ' → ' . $x['codigo'];
                foreach (['nombre' => 'Nombre', 'empresa' => 'Empresa', 'cargo' => 'Cargo'] as $k => $t) {
                    if ($define($x, $k) && $e[$k] !== $x[$k]) $que[] = $t . ': ' . ($e[$k] !== '' ? $e[$k] : '(vacío)') . ' → ' . ($x[$k] !== '' ? $x[$k] : '(vacío)');
                }
                $cambios[] = ['codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'que' => implode(' · ', $que)];
            }
        }
        if ($porAlias) $cuenta['ligados'] = count($porAlias);              // (CDU) carnets viejos ligados a su renglón (ver arriba)
        $info = $base + ['renglones' => count($nuevos), 'repetidos' => $repetidos, 'problemas' => $conHoja(array_slice($problemas, 0, 50)),
                         'total_problemas' => count($problemas), 'solo_id' => $soloId, 'cuenta' => $cuenta, 'cambios' => $cambios,
                         'muestra' => $conHoja(array_slice(array_values(array_map(fn($x) => array_diff_key($x, ['clave' => 1, 'asignado' => 1, 'req' => 1, 'ce' => 1, 'cc' => 1]), $nuevos)), 0, 8)),
                         'en_base' => count($existen)];
        if ($otraPersona) $info['ids_otra_persona'] = $otraPersona;       // (CDU, IDs fijos) renglones con un ID que ya es de otra persona
        if ($otroNumero) $info['otro_numero'] = $otroNumero;              // (CDU, IDs fijos) …y quien ya está con su carnet y llega con otro número
        if ($reorden) $info['hoja_reordenada'] = $reorden;                // (CDU, IDs fijos) la hoja parece ordenada o con renglones movidos
        if ($hojasIguales) $info['hojas_iguales'] = $hojasIguales;        // (CDU) una hoja trae las mismas personas que otra: se copió encima
        // (CDU, cuidado 48) la copia atrasada: lo que se queda como está (lo más nuevo) y quién lo había cargado
        if ($fusion || $seQuedanBase) {
            $listaA = []; $celdasA = 0;
            $etq = ['nombre' => 'Nombre', 'empresa' => 'Empresa', 'cargo' => 'Cargo'];
            foreach ($fusion as $c => $f) {
                $celdasA += count($f['campos']);
                if (count($listaA) >= 150) continue;
                $e = $existen[$c]; $que = []; $por = ''; $cuando = '';
                foreach ($etq as $k => $t) if (isset($f['campos'][$k])) $que[] = $t . ': ' . ((string)$e[$k] !== '' ? $e[$k] : '(vacío)') . ' → ' . ((string)$f['x_excel'][$k] !== '' ? $f['x_excel'][$k] : '(vacío)');
                if (is_array($f['q']) && is_array($f['q_excel'])) $que = array_merge($que, Requisitos::cambios($f['q'], $f['q_excel'], $hoyR));
                if (!$que) $que[] = count($f['campos']) === 1 ? '1 celda (como viene escrita en el Excel)' : count($f['campos']) . ' celdas (como vienen escritas en el Excel)';
                foreach ($f['campos'] as [, , $t, $pq]) if ($t > $cuando) { $cuando = $t; $por = $pq; }
                $listaA[] = ['c' => $c, 'codigo' => (string)$e['codigo'], 'carnet' => Planta::textoCarnet((string)$e['codigo']), 'nombre' => (string)$e['nombre'],
                             'empresa' => (string)$e['empresa'], 'celdas' => count($f['campos']), 'que' => $que, 'por' => $por, 'cuando' => $cuando,
                             'regresar' => isset($regresar[$c])];
            }
            $cargasA = [];
            foreach ($evidencia as $t => $ev) if (isset($noConoce[(string)$t])) $cargasA[] = ['cuando' => (string)$t, 'por' => $ev['por'], 'faltan' => $ev['faltan'], 'conoce' => $ev['conoce']];
            usort($cargasA, fn($a, $b) => strcmp($b['cuando'], $a['cuando']));
            $info['atrasado'] = ['celdas' => $celdasA, 'personas' => count($fusion), 'lista' => $listaA, 'cargas' => array_slice($cargasA, 0, 10),
                                 'regresan' => count(array_intersect_key($fusion, $regresar)), 'sustituir' => $sustituir,
                                 'puede_regresar' => ($usr['rol'] ?? '') === 'ADMIN' && !$auxiliar && !$seguro && !$sustituir,
                                 'se_quedan_base' => array_slice($seQuedanBase, 0, 100), 'se_quedan_base_total' => count($seQuedanBase)];
        }
        if ($mismaPersona) $info['misma_persona'] = $conHoja($mismaPersona);   // (CDU) …que quien revisa aprobó: la misma persona, nombre corregido
        if ($cambiosId) $info += ['ids_cambian' => count($cambiosId), 'cambios_id' => $conHoja(array_slice($cambiosId, 0, 60))];   // (CDU) del ID del sistema a su carnet
        if ($hojasFaltan) $info['hojas_faltan'] = $hojasFaltan;          // (CDU) las hojas que traía la última base de ingreso y éste no
        if ($otrasHojas) $info['hojas'] = $hojas;                         // (CDU, un Excel de varias hojas) cuáles se leyeron y cuáles no
        if ($deducidos) {                                                 // (CDU) el carnet que decía «CARNET»: el que le toca por su renglón
            // …si ese renglón terminó sin cargarse (p. ej. su número ya es de otra persona), la revisión no debe decir «así se carga»
            $fuera = array_flip(array_merge(array_column($problemas, 'renglon'), array_column($retenidos, 'renglon')));
            foreach ($deducidos as &$d) if (isset($fuera[$d['renglon']])) $d['no_se_carga'] = true;
            unset($d);
            $info['carnet_por_renglon'] = $conHoja($deducidos);
        }
        // Requisitos de ingreso: qué trae el archivo (de cualquiera de sus hojas), cómo están hoy y a cuántos les cambian
        $reqs = [];
        // (CDU, regla fechasMesDia) cada fecha dudosa de salud se decide UNA vez: la celda que no cambió desde la carga anterior conserva
        // la fecha que se le dio (Requisitos::conAntes; también quien pasa del ID del sistema a su carnet: lo suyo estaba en el ID de antes)
        if ($colsReqTodas) foreach ($nuevos as $c => $x) if (is_array($x['req'] ?? null))
            $reqs[(string)$c] = [$x['codigo'], $fusionQ[(string)$c] ?? Requisitos::conAntes($x['req'], $guardReq[(string)$c] ?? (!empty($x['de']) ? ($guardReq[(string)$x['de']] ?? null) : null), $refReq)];
        // (CDU) el carnet viejo ligado toma los requisitos de su renglón tal cual (la misma decisión de cada fecha) y a quien ya no viene
        // se le marca «no viene» (nv); se guardan aparte: no cuentan en el resumen de lo que trae el archivo
        $reqsAparte = [];
        foreach ($porAlias as $c => $x) if (isset($reqs[$x['alias']])) $reqsAparte[(string)$c] = [$x['codigo'], $reqs[$x['alias']][1]];
        $reqsAparte += $marcarNv;
        // (ATC) La fecha límite del IMSS de cada quien, con lo demás que ya tenía guardado; si el archivo no trae la columna, se queda la suya
        if ($conLim) {
            $guardL = Requisitos::de($this->pdo);
            $L = ['columna' => $limCol >= 0 ? XlsxSimple::columna($limCol) : '', 'titulo' => $limTit, 'aviso' => $limAviso, 'solo' => $soloLimite, 'sin_base' => $limSinBase,
                  'personas' => count($nuevos), 'con_fecha' => 0, 'sin_fecha' => 0, 'no_fecha' => count($limTexto), 'no_fecha_ej' => array_slice(array_values(array_unique(array_map(fn($v) => mb_substr((string)$v, 0, 40), $limTexto))), 0, 3),
                  'vencidos' => 0, 'por_vencer' => 0, 'dejan' => 0, 'vuelven' => 0, 'cambian' => 0, 'fechas' => [], 'lista' => [],
                  'en_base' => count($existen), 'guardadas' => count(array_filter($guardL, fn($q) => !empty($q['vi'])))];
            $en7 = date('Y-m-d', strtotime($hoyL . ' 12:00 +7 days'));
            foreach ($nuevos as $c => $x) {
                $c = (string)$c; $qa = $guardL[$c] ?? null;
                $qn = Requisitos::conLimite($reqs[$c][1] ?? ($limCol >= 0 ? $x['req'] : null), $qa, $limCol >= 0);
                if ($qn === null) unset($reqs[$c]); else $reqs[$c] = [$x['codigo'], $qn];
                if ($limCol < 0) continue;
                $vi = (string)($qn['vi'] ?? ''); $antesV = (string)($qa['vi'] ?? '');
                if ($vi !== '') { $L['con_fecha']++; $L['fechas'][$vi] = ($L['fechas'][$vi] ?? 0) + 1; } else $L['sin_fecha']++;
                if ($vi !== $antesV) $L['cambian']++;
                $ya = $vi !== '' && $hoyL >= $vi; $yaAntes = $antesV !== '' && $hoyL >= $antesV;
                if ($ya && !$yaAntes) $L['dejan']++;
                if (!$ya && $yaAntes) $L['vuelven']++;
                if (!$ya && $vi !== '' && $vi <= $en7) $L['por_vencer']++;
                if ($ya) { $L['vencidos']++; $L['lista'][] = ['renglon' => $x['renglon'], 'codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'empresa' => $x['empresa'], 'fecha' => $vi, 'antes' => $antesV]; }
            }
            arsort($L['fechas']);
            $L['fechas'] = array_map(fn($f, $n) => ['fecha' => (string)$f, 'n' => $n], array_keys(array_slice($L['fechas'], 0, 6, true)), array_slice($L['fechas'], 0, 6));
            usort($L['lista'], fn($a, $b) => [$a['empresa'], $a['nombre']] <=> [$b['empresa'], $b['nombre']]);
            $L['lista'] = array_slice($L['lista'], 0, 400);
            $info['limite'] = $L;
        }
        // (CDU) Qué cambia de los requisitos de cada persona que ya estaba, en palabras (antes → ahora) y el color de la caseta. Quien
        // se guardó con la versión anterior de la plataforma (formatoAnterior) puede cambiar sólo por la nueva lectura de fechas
        $reqCambios = []; $reqVisibles = 0; $reqLectura = 0; $reqSinVer = 0; $transiciones = [];
        if ($ingreso) foreach ($reqs as $c => [$cod, $qn]) {
            $x = $nuevos[$c];
            $de = $existen[$c] ?? (!empty($x['de']) ? ($existen[$x['de']] ?? null) : null);
            if (!$de) continue;                                          // (una persona nueva: no cambia, entra)
            $qa = $guardReq[$c] ?? (!empty($x['de']) ? ($guardReq[(string)$x['de']] ?? null) : null);
            if ($qa !== null && Requisitos::huella($qa) === Requisitos::huella($qn)) continue;
            $que = $qa === null ? ['Antes no tenía requisitos de ingreso guardados'] : Requisitos::cambios($qa, $qn, $hoyR);
            if (!$que) { $reqSinVer++; continue; }
            $reqVisibles++;
            $lect = Requisitos::formatoAnterior($qa);
            if ($lect) $reqLectura++;
            $ca = Requisitos::color($qa, $hoyR, (string)$de['empresa']); $cn = Requisitos::color($qn, $hoyR, (string)$x['empresa']);
            if ($ca !== $cn) $transiciones[($ca ?: 'sin') . '>' . $cn] = ($transiciones[($ca ?: 'sin') . '>' . $cn] ?? 0) + 1;
            if (count($reqCambios) < 150) $reqCambios[] = ['codigo' => $x['codigo'], 'carnet' => Planta::textoCarnet((string)$x['codigo']), 'nombre' => $x['nombre'],
                                                           'renglon' => $x['renglon'], 'que' => $que, 'antes' => $ca, 'ahora' => $cn, 'lectura' => $lect];
        }
        if ($ingreso) $cuenta['requisitos'] = $info['cuenta']['requisitos'] = $reqVisibles;                // (CDU) cuántas personas que ya estaban cambian en sus requisitos
        // (con la empresa de cada quien: el personal de una empresa exenta —CDU: AVBA— entra en verde aunque le falte algo)
        if ($colsReqTodas) $info['requisitos'] = Requisitos::resumen(array_column($reqs, 1), date('Y-m-d', ControlAccesos::ahora()),
                                                                     array_map(fn($c) => (string)($nuevos[$c]['empresa'] ?? ''), array_keys($reqs))) + [
            'cambian' => Requisitos::cuantosCambian($this->pdo, $reqs),
            'induccion' => (bool)$colsReqTodas['in'], 'medico' => $colsReqTodas['me'] >= 0, 'antidoping' => $colsReqTodas['ad'] >= 0,
            'tipos_curso' => count($colsReqTodas['cu']), 'sanciones' => (bool)$colsReqTodas['sa'],
            // (CDU) lo que cambia, persona por persona: cuántas en lo que se ve, de ésas cuántas se guardaron con la versión anterior de la
            // plataforma (pueden cambiar sólo por la nueva lectura de fechas), a cuántas sólo se les guarda de nuevo (no cambia nada que se
            // vea) y cuántas cambian de color en la caseta (antes>ahora: {"rojo>verde": 3})
            'cambian_visibles' => $reqVisibles, 'por_lectura' => $reqLectura, 'sin_cambio_visible' => $reqSinVer, 'transiciones' => (object)$transiciones,
            // la ruta crítica (CDU, Requisitos::rutaCritica): si el archivo trae el N° IMSS y el SUA
            'imss' => ($colsReqTodas['im'] ?? -1) >= 0, 'sua' => !empty($colsReqTodas['su'])];
        if ($auto) $info += ['asignados' => count($asignados), 'asignado_desde' => $asignados[0] ?? '', 'asignado_hasta' => $asignados ? end($asignados) : '',
                             'ids_asignados' => $asignados, 'por_nombre' => $porNombreBase, 'homonimos' => $conHoja(array_slice($homonimos, 0, 30)),
                             'parecidos' => $conHoja($parecidos),
                             'muestra_asignados' => $conHoja(array_slice(array_values(array_map(fn($x) => array_diff_key($x, ['clave' => 1, 'asignado' => 1, 'req' => 1, 'ce' => 1, 'cc' => 1]),
                                                                                       array_filter($nuevos, fn($x) => !empty($x['asignado'])))), 0, 8))];
        // Sólo la base de ingreso del cliente (trae requisitos): una lista de personas o de permisos no cuenta como «la base»
        if ($conFechaExcel) $info += $fechaExcel;
        // (CDU, Administración AVBA) «Sustituir toda la base» (ver arriba): el resumen de una sola pantalla. Cómo queda la base, quién entra
        // y quién sale, qué carnets cambian de nombre, los colores de la caseta y los avisos (informan, no detienen)
        if ($sustituir) {
            $porHoja = [];
            foreach ($nuevos as $x) { $kh = $variasHojas ? (string)($nombresHojas[intdiv((int)$x['renglon'], self::HOJA_RENGLONES)] ?? '') : ''; $porHoja[$kh] = ($porHoja[$kh] ?? 0) + 1; }
            $colores = ['verde' => 0, 'amarillo' => 0, 'rojo' => 0, 'sin' => 0];
            foreach ($nuevos as $c => $x) { $col = Requisitos::color($reqs[(string)$c][1] ?? null, $hoyR, (string)$x['empresa']); $colores[$col !== '' ? $col : 'sin']++; }
            $renombres = []; $nRen = 0; $nOtra = 0;
            foreach ($nuevos as $c => $x) {
                $e = $existen[$c] ?? null;
                if (!$e || (string)$e['nombre'] === (string)$x['nombre']) continue;
                $nRen++;
                $otra = !self::correccionDeNombre((string)$e['nombre'], (string)$x['nombre']);
                if ($otra) $nOtra++;
                if (count($renombres) < 200) $renombres[] = ['renglon' => $x['renglon'], 'carnet' => Planta::textoCarnet((string)$x['codigo']),
                                                             'antes' => (string)$e['nombre'], 'ahora' => (string)$x['nombre'], 'otra' => $otra];
            }
            usort($renombres, fn($a, $b) => [$b['otra'], $a['carnet']] <=> [$a['otra'], $b['carnet']]);   // primero los que pasan a OTRA persona
            $avisos = [];
            if (!empty($fechaExcel['excel_mas_viejo'])) $avisos[] = ['t' => 'viejo', 'x' => 'Este archivo se guardó el ' . self::fechaCorta((string)$guardado) . ', antes que el último que se cargó (' .
                self::fechaCorta((string)$fechaExcel['excel_mas_viejo']) . '): la base queda como dice este archivo, también los requisitos, el IMSS y el SUA.'];
            // (una hoja copiada encima de otra: lo primero, es lo más grave)
            foreach ($hojasIguales ?: [] as $hi) $avisos[] = ['t' => 'copia', 'x' => $hi['mensaje'] . ' Si sustituyes, quien venía sólo en esa hoja sale de la base.'];
            if ($reorden) $avisos[] = ['t' => 'reorden', 'x' => $reorden['mensaje'] . ' Si sustituyes, cada carnet queda con la persona que dice el Excel, con la fotografía, los permisos y el veto que ya tenía ese carnet.'];
            if ($hojasFaltan) $avisos[] = ['t' => 'hojas', 'x' => 'No trae ' . (count($hojasFaltan) === 1 ? 'la hoja ' : 'las hojas ') . implode(', ', array_map(fn($h) => '«' . $h . '»', $hojasFaltan)) .
                ', que traía la última base que se cargó: su gente sale de la base.'];
            foreach ($hojas as $h) if (empty($h['leida'])) $avisos[] = ['t' => 'sin_leer', 'x' => 'No se leyó la hoja «' . $h['nombre'] . '» (' . mb_strtolower((string)($h['motivo'] ?? ''), 'UTF-8') . '): su gente no entra a la base.'];
            if ($fusion) { $nc = 0; foreach ($fusion as $f) $nc += count($f['campos']);
                $avisos[] = ['t' => 'atrasado', 'x' => 'Este Excel no trae ' . ($nc === 1 ? '1 cambio que ya se había cargado' : $nc . ' cambios que ya se habían cargado') . ' (de ' . count($fusion) .
                    (count($fusion) === 1 ? ' persona' : ' personas') . '): es una copia atrasada. Si sustituyes, regresan a lo que dice el Excel.']; }
            if ($nOtra) $avisos[] = ['t' => 'otra', 'x' => ($nOtra === 1 ? '1 carnet pasa' : $nOtra . ' carnets pasan') . ' a OTRA persona (no es una corrección del nombre): la fotografía, los permisos y el veto de ese carnet se quedan con él.'];
            if (count($quitarRepl) > ($limiteR ?? self::REEMPLAZO_MAX)) $avisos[] = ['t' => 'muchos', 'x' => 'Salen ' . count($quitarRepl) . ' personas de la base: revisa que el Excel esté completo.'];
            $propiosN = (int)$this->pdo->query("SELECT COUNT(*) FROM personal WHERE NOT (" . self::sinPropios() . ")")->fetchColumn();
            $pasan = array_merge($cambiosId, $cambiosCarnet);
            $info['sustituir'] = [
                'quedan' => count($nuevos), 'por_hoja' => $porHoja, 'entran' => (int)$cuenta['nuevos'], 'cambian' => (int)$cuenta['cambian'], 'iguales' => (int)$cuenta['iguales'],
                'salen' => count($quitarRepl),
                'salen_lista' => array_map(fn($x) => ['carnet' => $x['carnet'], 'nombre' => $x['nombre'], 'empresa' => $x['empresa'], 'avisos' => array_column($x['avisos'], 'x')],
                                           array_slice($reemplazo['personas'] ?? [], 0, 300)),
                'renombres' => $conHoja($renombres), 'renombres_total' => $nRen, 'renombres_otra' => $nOtra,
                'pasan_carnet' => count($pasan), 'pasan_lista' => $conHoja(array_slice($pasan, 0, 100)),
                'dos_carnets' => count($dosCarnets), 'ligas' => count($quitarAlias), 'propios' => $propiosN,
                'colores' => $colores, 'avisos' => $avisos, 'no_se_cargan' => count($problemas),
            ];
        }
        // (CDU, la base de ingreso) lo nuevo de la revisión (ver arriba): qué cambia de los requisitos, quién ya no viene, los carnets
        // ligados, la misma persona con dos carnets y el renglón sin carnet que no se carga aunque trae otros datos
        if ($ingreso) {
            $info['req_cambios'] = $conHoja($reqCambios);
            if ($yaNoVienen) $info['ya_no_vienen'] = array_map(function ($y) use ($conHoja) { $y['parece'] = $conHoja($y['parece']); return $y; }, array_slice($yaNoVienen, 0, 200));
            if ($noVienen) $info['no_vienen'] = $noVienen;
            if ($ligados) $info['ligados'] = array_map(function ($y) use ($conHoja) { $y['con'] = $conHoja([$y['con']])[0]; unset($y['parece']); return $y; }, $ligados);
            if ($dosCarnets) $info['dos_carnets'] = array_map(fn($g) => array_merge($g, ['carnets' => $conHoja($g['carnets'])]), $dosCarnets);
            if ($posibles) $info['posibles_dos'] = array_map(fn($g) => array_merge($g, ['carnets' => $conHoja($g['carnets'])]), $posibles);
            if ($ignorados) $info['renglones_ignorados'] = $conHoja($ignorados);
        }
        // (CDU) El auxiliar no carga lo que puede regresar o revolver la base: un Excel más viejo que el último que se cargó (regresaría
        // los requisitos, el IMSS y el SUA), uno sin la fecha en que se guardó (un .csv: así no se sabe si es viejo), uno que no es la
        // base de ingreso (con IDs automáticos, una lista de sólo nombres le pondría un ID nuevo a cada uno) o uno con demasiadas
        // personas nuevas de golpe (la misma regla de la copia de Drive). La revisión lo dice (bloqueo_auxiliar) y la página esconde
        // «Cargar a la base»; ésos los carga Administración AVBA o el administrador de la planta, como siempre.
        if ($auxiliar) {
            $bloqueo = $this->bloqueoAuxiliar((bool)$colsReqTodas, $guardado, count($existen), (int)$cuenta['nuevos'], $guardadoFuturo,
                                              $hojasIguales ? $hojasIguales[0]['mensaje'] : ($reorden ? $reorden['mensaje'] : ''));
            if ($bloqueo !== '') {
                $info['bloqueo_auxiliar'] = $bloqueo;
                if ($aplicar) { $this->soltarCandado($candado); return ['status' => 'error', 'codigo' => 'AUXILIAR', 'message' => $bloqueo . ' Pídele a Administración AVBA que lo revise.'] + $info; }
            }
        }
        // (ATC) ¿Es la base de OTRA planta? Allá el ID es el de la credencial del cliente, sólo números; los carnets de las otras plantas llevan
        // letras («AVBA-0001»). Pasó el 14/12/2026: 373 personas de CDU quedaron en la base de ATC. La revisión lo dice en rojo a todos
        if (CuentasCarga::disponible()) {
            $conLetras = array_values(array_filter($nuevos, fn($x) => preg_match('/[A-Z]/i', (string)$x['codigo'])));
            if (count($conLetras) >= self::OTRA_PLANTA_MIN) $info['otra_planta'] = count($conLetras) . ' personas traen un ID con letras (' .
                implode(', ', array_map(fn($x) => (string)$x['codigo'], array_slice($conLetras, 0, 2))) . '…) y los IDs de la planta ' . Planta::nombre() . ' son sólo números: parece la base de otra planta.';
        }
        // (ATC) La cuenta con la casilla no carga la primera base ni la de otra planta: eso lo ve Administración AVBA o el administrador de la planta
        if ($porCuenta) {
            $bloqueo = !$existen ? 'La base del personal está vacía: la primera carga la hace Administración AVBA.' : ($info['otra_planta'] ?? '');
            if ($bloqueo !== '') {
                $info['bloqueo_auxiliar'] = $bloqueo;
                if ($aplicar) { $this->soltarCandado($candado); return ['status' => 'error', 'codigo' => 'CARGA_CUENTA', 'message' => $bloqueo . ' Pídele a Administración AVBA que lo revise.'] + $info; }
            }
        }
        // (CDU) «Reemplazar la base con este Excel» (ver arriba): sólo Administración AVBA y sólo con la base completa
        if ($puedeReemplazar) $info['reemplazo_disponible'] = true;
        if ($reemplazo) $info['reemplazo'] = $reemplazo;
        if ($aplicar && !empty($p['reemplazar'])) {
            $noR = !$puedeReemplazar ? 'Reemplazar la base con el Excel sólo lo hace Administración AVBA, con la base de ingreso del cliente.'
                 : ($reemplazo['bloqueo'] !== '' ? 'No se puede reemplazar la base: ' . $reemplazo['bloqueo'] : '');
            if ($noR !== '') { $this->soltarCandado($candado); return ['status' => 'error', 'codigo' => 'REEMPLAZO', 'message' => $noR . ' Quita la marca «Reemplazar la base» para cargar el Excel sin quitar a nadie.'] + $info; }
        }
        if (!$aplicar) return $info + ['aplicado' => false];
        if (!$nuevos) {
            $this->soltarCandado($candado);
            // La copia automática de Drive con todo apartado para revisar (p. ej. IDs que ya son de otra persona): la base no
            // cambia y la tarjeta enseña qué quedó por revisar
            if ($seguro && $retenidos) {
                usort($retenidos, fn($a, $b) => $a['renglon'] <=> $b['renglon']);
                return ['aplicado' => true, 'aplicados' => ['nuevos' => 0, 'actualizados' => 0, 'requisitos' => 0], 'retenidos' => $conHoja($retenidos),
                        'message' => 'Base sin cambios: ' . count($retenidos) . (count($retenidos) === 1 ? ' queda' : ' quedan') . ' por revisar.'] + $info;
            }
            return ['status' => 'error', 'message' => $otraPersona
                ? 'No hay nada que cargar: ' . ($otraPersona === 1 ? 'el renglón trae un ID que ya es' : 'los renglones traen IDs que ya son') . ' de otra persona (ver la lista).'
                : 'No hay renglones con ID y nombre para guardar.'] + $info;
        }

        $quien = mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150);
        // (los dos últimos: 1 = la empresa / el cargo vacíos dejan vacío el dato; ver $define)
        $ins = $this->pdo->prepare(
            "INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)
             ON DUPLICATE KEY UPDATE codigo = VALUES(codigo), nombre = VALUES(nombre),
               empresa = IF(? = 1 OR VALUES(empresa) <> '', VALUES(empresa), empresa), cargo = IF(? = 1 OR VALUES(cargo) <> '', VALUES(cargo), cargo),
               actualizado = NOW(), actualizado_por = VALUES(actualizado_por)");
        // El ID que puso el sistema entra como nuevo (nunca encima de alguien: si ya existiera, no se guarda nada)
        $insNuevo = $this->pdo->prepare("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)");
        $maxBase = 0;
        foreach ($existen as $c => $_) if (ctype_digit((string)$c)) $maxBase = max($maxBase, (int)$c);
        $hechos = ['nuevos' => 0, 'actualizados' => 0];
        // (CDU) A quien se le cambia el ID del sistema por el de su carnet: su renglón pasa al ID nuevo con sus datos. Si la empresa (o
        // el cargo) se pone se decide AQUÍ y va como 1 o 0: comparar en SQL un valor enviado con un texto fijo («? <> ''») falla en el
        // servidor de producción («Illegal mix of collations … for operation '<>'», 15/12/2026, al sustituir la base: ahí el valor
        // enviado y el texto fijo se comparan con reglas distintas; ver Database::conexion)
        $mover = $this->pdo->prepare("UPDATE personal SET clave = ?, codigo = ?, nombre = ?, empresa = IF(? = 1, ?, empresa), cargo = IF(? = 1, ?, cargo),
                                        actualizado = NOW(), actualizado_por = ? WHERE clave = ?");
        $movidos = [];
        if ($cambiosId || $cambiosCarnet) self::antesDeMover($this->pdo);   // antes de la transacción (crear una tabla la cerraría)
        if ($ingreso) { self::asegurarLigas($this->pdo); Requisitos::asegurar($this->pdo); HistorialCeldas::asegurar($this->pdo); }
        $retenidosC = [];
        $this->pdo->beginTransaction();
        try {
            foreach ($nuevos + $porAlias as $c => $x) {
                $ve = $define($x, 'empresa') ? 1 : 0; $vc = $define($x, 'cargo') ? 1 : 0;
                if (!empty($x['de'])) {
                    $mover->execute([(string)$c, $x['codigo'], $x['nombre'], ($ve || (string)$x['empresa'] !== '') ? 1 : 0, $x['empresa'],
                                     ($vc || (string)$x['cargo'] !== '') ? 1 : 0, $x['cargo'], $quien, (string)$x['de']]);
                    $this->moverDatosDeId((string)$x['de'], (string)$c, $x['codigo']);
                    $movidos[] = [(string)$x['de'], (string)$c];
                    $hechos['actualizados']++;
                    continue;
                }
                $e = $existen[$c] ?? null;
                if ($e && $esIgual($e, $x)) continue;
                if ($seguro && ($r = self::motivoParaRevisar($e, $x, (string)$c, $maxBase))) { $retenidos[] = $r; unset($reqs[(string)$c]); $retenidosC[(string)$c] = true; continue; }
                if (!empty($x['asignado'])) $insNuevo->execute([$c, $x['codigo'], $x['nombre'], $x['empresa'], $x['cargo'], $quien]);
                else $ins->execute([$c, $x['codigo'], $x['nombre'], $x['empresa'], $x['cargo'], $quien, $ve, $vc]);
                $hechos[$e ? 'actualizados' : 'nuevos']++;
            }
            if ($asignados) $this->anotarUltimoId((int)end($asignados));
            // (CDU) las ligas que se aprobaron en esta revisión y las que se quitaron (la de antes queda en el historial)
            if ($altaAlias || $quitarAlias) {
                $cerrar = $this->pdo->prepare("UPDATE personal_alias SET vigente = NULL, quitado = NOW(), quitado_por = ? WHERE clave = ? AND vigente = 1");
                foreach (array_keys($altaAlias + $quitarAlias) as $c) $cerrar->execute([$quien, (string)$c]);
                $alta = $this->pdo->prepare("INSERT INTO personal_alias (clave, codigo, nombre, de_clave, codigo_de, nombre_de, creado, creado_por, vigente) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, 1)");
                foreach ($altaAlias as $a) $alta->execute([$a['clave'], $a['codigo'], $a['nombre'], $a['de_clave'], $a['codigo_de'], $a['nombre_de'], $quien]);
            }
            // (un carnet viejo ligado cuyo renglón quedó por revisar en la copia de Drive tampoco toma sus requisitos)
            foreach ($reqsAparte as $c => $_) if (isset($porAlias[$c]) && !isset($reqs[$porAlias[$c]['alias']])) unset($reqsAparte[$c]);
            $hechos['requisitos'] = Requisitos::guardar($this->pdo, $reqs + $reqsAparte, $quien);
            // (CDU, cuidado 48) lo que cambió de cada celda con esta carga (el valor de antes queda reemplazado a esta hora)
            if ($ingreso) {
                $cambiosH = [];
                foreach ($nuevos as $c => $x) {
                    $c = (string)$c;
                    if (isset($retenidosC[$c])) continue;
                    $deC = !empty($x['de']) ? (string)$x['de'] : $c;
                    $e = $existen[$deC] ?? null;
                    $qa = $guardReq[$deC] ?? null;
                    $qd = array_key_exists($c, $reqs) ? $reqs[$c][1] : $qa;
                    $perA = $e ? ['nombre' => (string)$e['nombre'], 'empresa' => (string)$e['empresa'], 'cargo' => (string)$e['cargo']] : [];
                    $perD = ['nombre' => (string)$x['nombre'],
                             'empresa' => (!$e || $define($x, 'empresa')) ? (string)$x['empresa'] : (string)$e['empresa'],
                             'cargo' => (!$e || $define($x, 'cargo')) ? (string)$x['cargo'] : (string)$e['cargo']];
                    $antes = HistorialCeldas::campos($perA, $qa) + ($e ? [HistorialCeldas::BASE => '1'] : []);
                    $despues = HistorialCeldas::campos($perD, $qd) + [HistorialCeldas::BASE => '1'];
                    if ($antes !== $despues) $cambiosH[$c] = [$antes, $despues];
                }
                $hechos['celdas'] = $cambiosH ? HistorialCeldas::anotar($this->pdo, $cambiosH, $quien, HistorialCeldas::horaNueva($this->pdo)) : 0;
            }
            // (CDU) «Reemplazar la base con este Excel»: quien no viene sale de la base con sus requisitos (y su liga, si tenía); sus
            // entradas y salidas, su fotografía, sus permisos, su veto, sus incidencias y su liga de la asistencia se quedan con su ID
            if ($quitarRepl) {
                $borrar = $this->pdo->prepare("DELETE FROM personal WHERE clave = ?");
                $borrarReq = $this->pdo->prepare("DELETE FROM personal_requisitos WHERE clave = ?");
                $cerrarL = $this->pdo->prepare("UPDATE personal_alias SET vigente = NULL, quitado = NOW(), quitado_por = ? WHERE clave = ? AND vigente = 1");
                $hechos['quitados'] = 0;
                foreach ($quitarRepl as $c => $_) {
                    $borrar->execute([(string)$c]);
                    if ($borrar->rowCount()) $hechos['quitados']++;
                    $borrarReq->execute([(string)$c]);
                    $cerrarL->execute([$quien, (string)$c]);
                }
            }
            $this->pdo->commit();
        } catch (\Throwable $e) { $this->pdo->rollBack(); $this->soltarCandado($candado); throw $e; }
        $this->soltarCandado($candado);
        // Si su ID del sistema estaba ligado a un colaborador del control de asistencia, su carnet queda ligado (como en «guardar»)
        if ($movidos && class_exists('Asistencia')) foreach ($movidos as [$a, $b]) Asistencia::alCambiarId($this->pdo, $a, $b, $usr);
        if ($movidos) $hechos['ids_cambiados'] = count($movidos);
        if ($hechos['requisitos'] && !$hechos['nuevos'] && !$hechos['actualizados'] && empty($hechos['quitados'])) $this->tocarVersion();   // las tabletas bajan los requisitos nuevos
        if ($hechos['nuevos'] || $hechos['actualizados'] || !empty($hechos['quitados'])) {
            $this->tocarVersion();                                        // sólo si cambió algo: si no, las tabletas no vuelven a bajar la base
            // Control de asistencia: si algún ID ligado a un colaborador cambió de persona, esa liga deja de contar desde ahora
            if (class_exists('Asistencia')) Asistencia::alCambiarBase($this->pdo);
        }
        usort($retenidos, fn($a, $b) => $a['renglon'] <=> $b['renglon']);
        $idsNuevos = $asignados ? ' IDs nuevos: ' . (count($asignados) === 1 ? 'el ' . $asignados[0] : 'del ' . $asignados[0] . ' al ' . end($asignados)) . '.' : '';
        $noSeCargaron = count($problemas) ? ' ' . count($problemas) . (count($problemas) === 1 ? ' renglón no se cargó' : ' renglones no se cargaron') . ' (ver la lista).' : '';
        $req = $conLim && $limCol >= 0 ? ' Fecha límite del IMSS: ' . $info['limite']['con_fecha'] . ($info['limite']['con_fecha'] === 1 ? ' persona con su fecha' : ' personas con su fecha') . ' (' . $info['limite']['cambian'] . ' cambiaron)' .
               ($info['limite']['vencidos'] ? '; ' . $info['limite']['vencidos'] . ($info['limite']['vencidos'] === 1 ? ' ya no puede entrar' : ' ya no pueden entrar') . ' (IMSS vencido).' : '; nadie la tiene vencida.')
             : ($hechos['requisitos'] ? ' Requisitos de ingreso al día de ' . $hechos['requisitos'] . ($hechos['requisitos'] === 1 ? ' persona.' : ' personas.') : '');
        $nSis = count($movidos) - count($cambiosCarnet); $nCar = count($movidos) - $nSis;
        $carnets = ($nSis > 0 ? ' ' . $nSis . ($nSis === 1 ? ' persona cambió' : ' personas cambiaron') . ' el ID que le había puesto el sistema por el de su carnet.' : '')
                 . ($nCar > 0 ? ' ' . $nCar . ($nCar === 1 ? ' persona pasó' : ' personas pasaron') . ' al carnet que trae el Excel (con su fotografía, sus permisos y su veto).' : '');
        // (CDU) lo que quien revisó aprobó como la misma persona: su carnet conserva a su dueño, con el nombre corregido
        if ($mismaPersona) $carnets .= ' ' . (count($mismaPersona) === 1 ? 'A 1 carnet se le corrigió el nombre' : 'A ' . count($mismaPersona) . ' carnets se les corrigió el nombre') . ' (la misma persona).';
        // (CDU) lo que cambia de los requisitos, los carnets ligados y quien ya no viene
        if ($ingreso && $reqVisibles) $req .= ' A ' . $reqVisibles . ($reqVisibles === 1 ? ' persona que ya estaba le cambian' : ' personas que ya estaban les cambian') . ' sus requisitos (ver la lista).';
        $ingresoTxt = '';
        if ($porAlias) $ingresoTxt .= ' ' . (count($porAlias) === 1 ? '1 carnet ligado tomó' : count($porAlias) . ' carnets ligados tomaron') . ' los datos de su renglón' .
                                   ($altaAlias ? ' (' . count($altaAlias) . (count($altaAlias) === 1 ? ' liga nueva' : ' ligas nuevas') . ')' : '') . '.';
        if ($quitarAlias) $ingresoTxt .= ' Se ' . (count($quitarAlias) === 1 ? 'quitó 1 liga' : 'quitaron ' . count($quitarAlias) . ' ligas') . '.';
        // (cuidado 48) la copia atrasada: lo que se quedó como estaba
        $quedoA = 0; $quedoP = 0;
        if (!$sustituir) foreach ($fusion as $c => $f) if (!isset($regresar[$c])) { $quedoA += count($f['campos']); $quedoP++; }
        if ($quedoA) $ingresoTxt .= ' Este Excel estaba atrasado en ' . ($quedoA === 1 ? '1 celda' : $quedoA . ' celdas') . ' de ' . ($quedoP === 1 ? '1 persona' : $quedoP . ' personas') .
                                   ': se quedó lo más nuevo (ya se había cargado).';
        if ($seQuedanBase) $ingresoTxt .= ' ' . (count($seQuedanBase) === 1 ? '1 persona que agregó otra carga no viene en este Excel: se queda' : count($seQuedanBase) . ' personas que agregó otra carga no vienen en este Excel: se quedan') . ' sin la marca «no viene».';
        if ($marcarNv) $ingresoTxt .= ' ' . count($marcarNv) . (count($marcarNv) === 1 ? ' persona ya no viene' : ' personas ya no vienen') . ' en la base de ingreso: la caseta lo avisa en amarillo.';
        if (!empty($hechos['quitados'])) $ingresoTxt .= ' Se ' . ($hechos['quitados'] === 1 ? 'quitó de la base 1 persona que no venía' : 'quitaron de la base ' . $hechos['quitados'] . ' personas que no venían')
            . ' en el Excel (sus entradas, salidas, fotografías y permisos se quedan).';
        $mensaje = $seguro
            ? 'Base actualizada: ' . $hechos['nuevos'] . ' nuevos y ' . $hechos['actualizados'] . ' con cambios de empresa o cargo.' . $ingresoTxt . $idsNuevos . $req
              . ($retenidos ? ' ' . count($retenidos) . (count($retenidos) === 1 ? ' queda' : ' quedan') . ' por revisar.' : '') . $noSeCargaron
            : 'Base actualizada: ' . $cuenta['nuevos'] . ' nuevos, ' . $cuenta['cambian'] . ' con cambios y ' . $cuenta['iguales'] . ' sin cambios.' . $carnets . $ingresoTxt . $idsNuevos . $req . $noSeCargaron;
        // (CDU) «Sustituir toda la base»: cómo quedó, en palabras
        if ($sustituir) {
            $S = $info['sustituir'] ?? [];
            $mensaje = 'Base sustituida con este Excel: quedan ' . count($nuevos) . ' personas (' . $cuenta['nuevos'] . ($cuenta['nuevos'] === 1 ? ' nueva, ' : ' nuevas, ') . $cuenta['cambian'] . ' con cambios y ' . $cuenta['iguales'] . ' sin cambios).'
                . (!empty($S['renombres_total']) ? ' ' . ($S['renombres_total'] === 1 ? '1 carnet tomó' : $S['renombres_total'] . ' carnets tomaron') . ' el nombre que trae el Excel.' : '')
                . $carnets . $ingresoTxt . $idsNuevos
                . ($hechos['requisitos'] ? ' Requisitos de ingreso de ' . $hechos['requisitos'] . ($hechos['requisitos'] === 1 ? ' persona guardados de nuevo.' : ' personas guardados de nuevo.') : '')
                . $noSeCargaron;
        }
        // «Revisar y cargar» de una copia de Drive: queda cargada, con quién lo hizo
        if ($copiaDrive > 0) CopiaDrive::marcarCargada($this->pdo, $copiaDrive, $usr, $mensaje);
        // (regla sharepoint, CDU) la fecha del Excel que se acaba de cargar: con ella se compara el siguiente
        if ($conFechaExcel && $guardado && !$guardadoFuturo) {               // la fecha anotada nunca baja (cargar uno viejo a propósito no apaga el aviso)
            // …y nunca pasa de la hora de la carga: una fecha en el futuro escrita en el archivo no se anota (no deja bloqueados a los demás)
            $tope = date('Y-m-d H:i:s', ControlAccesos::ahora());
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('excel_guardado_cargado', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = IF(valor > ?, VALUES(valor), GREATEST(valor, VALUES(valor))), actualizado = NOW()")
                      ->execute([min((string)$guardado, $tope), date('Y-m-d H:i:s', ControlAccesos::ahora() + self::GUARDADO_FUTURO_S)]);
        }
        // (CDU, la base de ingreso) las hojas que trae: la siguiente revisión avisa si falta alguna (y no marca «no viene» a nadie)
        // (con el auxiliar o la copia de Drive, una hoja que falta se sigue esperando: sólo Administración y la planta, que vieron el aviso,
        // dejan como «la base» un archivo con menos hojas)
        if ($ingreso && $hojasLeidas) {
            $txt = '';
            foreach (($auxiliar || $seguro) ? array_merge($hojasLeidas, $hojasFaltan) : $hojasLeidas as $nh) { if (strlen($txt . "\n" . $nh) > 250) break; $txt .= ($txt === '' ? '' : "\n") . $nh; }
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('ingreso_hojas', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([$txt]);
        }
        // El historial de las cargas (personal_cargas; «Últimas cargas de la base» en Personal y permisos): quién, cuándo, de dónde y qué
        // pasó. Fuera de la transacción (la tabla se crea aquí si falta: un CREATE TABLE dentro la cerraría). El archivo no se guarda.
        // Donde alguien más sube el Excel (conHistorialCargas: el auxiliar en CDU, una cuenta con la casilla en ATC)
        if (self::conHistorialCargas()) try {
            $ruta = (string)($archivo['tmp_name'] ?? '');
            self::anotarCarga($this->pdo, $usr, $origen, (string)($archivo['name'] ?? ''), $guardado, is_file($ruta) ? (string)hash_file('sha256', $ruta) : '', [
                'nuevos' => (int)$hechos['nuevos'], 'actualizados' => (int)$hechos['actualizados'], 'requisitos' => (int)($hechos['requisitos'] ?? 0),
                'requisitos_cambian' => $ingreso ? $reqVisibles : 0,
                // (CDU) quién cambió de color en la caseta con esta carga (para que Administración revise lo que cargó el auxiliar)
                'colores' => array_values(array_map(fn($x) => ['carnet' => $x['carnet'], 'nombre' => $x['nombre'], 'antes' => $x['antes'], 'ahora' => $x['ahora']],
                                                    array_slice(array_values(array_filter($reqCambios, fn($x) => $x['antes'] !== $x['ahora'])), 0, 60))),
                'colores_total' => count(array_filter($reqCambios, fn($x) => $x['antes'] !== $x['ahora'])),
                'ids_asignados' => count($asignados), 'ids_desde' => $asignados[0] ?? '', 'ids_hasta' => $asignados ? (string)end($asignados) : '',
                'ids_cambiados' => count($movidos),
                'cambios_id' => array_map(fn($x) => ['nombre' => $x['nombre'], 'antes' => $x['antes'], 'ahora' => $x['ahora']], array_slice(array_merge($cambiosId, $cambiosCarnet), 0, 60)),
                'misma_persona' => array_map(fn($x) => ['carnet' => $x['carnet'], 'antes' => $x['antes'], 'ahora' => $x['ahora']], $mismaPersona),
                'ligas' => array_values(array_map(fn($a) => ['carnet' => Planta::textoCarnet((string)$a['codigo']), 'nombre' => $a['nombre'],
                                                             'con' => Planta::textoCarnet((string)$a['codigo_de']), 'nombre_con' => $a['nombre_de']], $altaAlias)),
                'atrasado' => $quedoA, 'atrasado_personas' => $quedoP, 'atrasado_regresan' => count(array_intersect_key($fusion, $regresar)),
                'ligas_quitadas' => count($quitarAlias), 'no_vienen' => count($marcarNv), 'no_cargados' => count($problemas), 'retenidos' => count($retenidos),
                // (CDU) «Reemplazar la base con este Excel»: quién salió de la base (sus registros, fotografía y permisos se quedan)
                'quitados' => (int)($hechos['quitados'] ?? 0),
                'quitados_lista' => array_values(array_map(fn($c) => ['carnet' => Planta::textoCarnet((string)$quitarRepl[$c]), 'nombre' => (string)($existen[$c]['nombre'] ?? '')],
                                                           array_slice(array_keys($quitarRepl), 0, 200))),
                'excel_mas_viejo' => $fechaExcel['excel_mas_viejo'] ?? null, 'mensaje' => $mensaje,
                // (ATC) la fecha límite del IMSS que dejó esta carga
                'limite' => $limCol >= 0 ? array_intersect_key($info['limite'], array_flip(['con_fecha', 'cambian', 'vencidos', 'solo'])) : null,
                // (CDU) «Sustituir toda la base» (empezar de cero, sin revisión): se dice como tal y qué carnets tomaron otro nombre
                'sustituida' => $sustituir,
                'renombres' => $sustituir ? array_map(fn($x) => ['carnet' => $x['carnet'], 'antes' => $x['antes'], 'ahora' => $x['ahora']],
                                                      array_slice($info['sustituir']['renombres'] ?? [], 0, 60)) : [],
                'renombres_total' => $sustituir ? (int)($info['sustituir']['renombres_total'] ?? 0) : 0,
            ]);
        } catch (\Throwable $e) {
            error_log('[personal] historial de la carga: ' . $e->getMessage());       // el historial nunca impide la carga
        }
        return ['aplicado' => true, 'aplicados' => $hechos, 'message' => $mensaje] + ($seguro ? ['retenidos' => $conHoja($retenidos)] : []) + $info;
    }

    /** (CDU) Por qué el auxiliar no puede cargar este archivo ('' si puede). Ver importar. */
    /** Cuántos segundos después de la hora del servidor puede decir el archivo que se guardó (un reloj un poco adelantado). */
    const GUARDADO_FUTURO_S = 600;
    /** (ATC) Desde cuántas personas con letras en su ID la revisión dice que parece la base de otra planta. */
    const OTRA_PLANTA_MIN = 5;
    private function bloqueoAuxiliar(bool $esIngreso, ?string $guardado, int $enBase, int $nuevos, bool $futuro = false, string $reorden = ''): string {
        if (!$esIngreso) return 'Este archivo no es la base de ingreso del cliente: no trae los requisitos de ingreso (inducción, salud, IMSS o SUA).';
        if (!$guardado) return 'El archivo no dice cuándo se guardó (¿es un .csv?): carga el Excel (.xlsx) tal como lo descargaste de SharePoint.';
        if ($futuro) return 'El archivo dice que se guardó el ' . self::fechaCorta((string)$guardado) . ', después de la hora de ahora: no puede ser (¿el reloj de esa computadora está mal?). '
            . 'Descárgalo otra vez de SharePoint.';
        $f = self::fechaDelExcel($this->pdo, $guardado);
        if (!empty($f['excel_mas_viejo'])) return 'Este archivo es más viejo que el último que se cargó (se guardó el ' . self::fechaCorta((string)$guardado)
            . '; el último, el ' . self::fechaCorta((string)$f['excel_mas_viejo']) . '): descarga la versión más nueva de SharePoint.';
        if ($enBase === 0) return 'La base del personal está vacía: la primera carga la hace Administración AVBA.';
        if ($reorden !== '') return $reorden;
        if (!class_exists('CopiaDrive')) require_once __DIR__ . '/Drive.php';
        $limite = max(CopiaDrive::NUEVOS_MIN, (int)ceil($enBase * CopiaDrive::NUEVOS_PARTE));
        if ($nuevos > $limite) return 'Trae ' . $nuevos . ' personas nuevas de golpe (más de ' . $limite . '): puede que el archivo haya cambiado de columnas.';
        return '';
    }
    /**
     * (CDU, varias hojas) Las hojas que traen las MISMAS personas que otra: el mismo carnet con el mismo nombre en al menos
     * HOJA_COPIA_MIN renglones y en el 80 % de la hoja más chica (se copió una hoja encima de otra). $filas: los renglones con persona
     * del archivo ($filasArchivo de importar: renglon —con su hoja—, codigo, nombre). [{hojas: [a, b], iguales, personas: [na, nb],
     * mensaje}] o [] si no hay.
     */
    private static function hojasIguales(array $filas, array $nombresHojas): array {
        $pares = [];
        foreach ($filas as $f) {
            if ((string)$f['codigo'] === '') continue;
            $pares[intdiv((int)$f['renglon'], self::HOJA_RENGLONES)][ControlAccesos::claveId((string)$f['codigo']) . '|' . self::letras((string)$f['nombre'])] = true;
        }
        $ks = array_keys($pares); sort($ks);
        $out = [];
        foreach ($ks as $i => $a) foreach (array_slice($ks, $i + 1) as $b) {
            $na = count($pares[$a]); $nb = count($pares[$b]);
            $iguales = count(array_intersect_key($pares[$a], $pares[$b]));
            if ($iguales < self::HOJA_COPIA_MIN || $iguales < 0.8 * min($na, $nb)) continue;
            $ha = (string)($nombresHojas[$a] ?? ''); $hb = (string)($nombresHojas[$b] ?? '');
            $out[] = ['hojas' => [$ha, $hb], 'iguales' => $iguales, 'personas' => [$na, $nb],
                      'mensaje' => 'Las hojas «' . $ha . '» y «' . $hb . '» traen a las mismas ' . number_format($iguales) . ' personas (el mismo carnet con el mismo nombre): '
                                 . 'parece que una hoja se copió encima de la otra, y la gente que debía venir en una de ellas no viene. No lo cargues así: '
                                 . 'pide la versión correcta del archivo (en SharePoint, «Historial de versiones»).'];
        }
        return $out;
    }
    /**
     * (CDU) El aviso de la hoja ordenada o con renglones movidos (ver importar): «La hoja «PARO» parece ordenada o con renglones
     * movidos: 230 renglones…». $r: renglones, otro_numero y hojas [{hoja, renglones}].
     */
    private static function textoReorden(array $r): string {
        $hojas = array_values(array_filter($r['hojas'], fn($h) => $h['hoja'] !== ''));
        $donde = !$hojas ? 'El archivo parece ordenado'
            : (count($hojas) === 1 ? 'La hoja «' . $hojas[0]['hoja'] . '» parece ordenada'
               : 'Las hojas ' . implode(', ', array_map(fn($h) => '«' . $h['hoja'] . '» (' . $h['renglones'] . ')', $hojas)) . ' parecen ordenadas');
        return $donde . ' o con renglones movidos: ' . $r['renglones'] .
            ' renglones traen a una persona con un número de carnet que no es el suyo. En el Excel del cliente el número del carnet es una fórmula ' .
            '(cada renglón suma 1 al de arriba): al ordenar la hoja, o al insertar o borrar un renglón a la mitad, los números cambian de persona ' .
            'y ya no coinciden con los carnets impresos. No lo cargues: pide la versión anterior del archivo (en SharePoint, «Historial de versiones») ' .
            'o que regresen la hoja a como estaba.';
    }
    private static function fechaCorta(string $t): string {
        return strlen($t) >= 16 ? substr($t, 8, 2) . '/' . substr($t, 5, 2) . '/' . substr($t, 0, 4) . ' a las ' . substr($t, 11, 5) : $t;
    }

    /**
     * El historial de las cargas de la base del personal: una por «Cargar a la base» (y por cada copia de Drive que se carga sola), con
     * quién, su perfil, cuándo, de dónde (excel | sharepoint | drive | drive_auto), el nombre del archivo, cuándo se guardó el Excel, su
     * huella (sha256) y un resumen (nuevos, cambios, requisitos, IDs puestos y cambiados, «misma persona» y ligas aprobadas, renglones
     * que no se cargaron). EL ARCHIVO NO SE GUARDA (trae NSS e IMSS). Tabla propia (el hosting no deja ALTER): nace completa.
     */
    public static function asegurarCargas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS personal_cargas (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               cuando         DATETIME     NOT NULL,
               usuario        VARCHAR(60)  NOT NULL DEFAULT '',
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               rol            VARCHAR(20)  NOT NULL DEFAULT '',
               origen         VARCHAR(20)  NOT NULL DEFAULT 'excel',
               archivo        VARCHAR(200) NOT NULL DEFAULT '',
               excel_guardado DATETIME     NULL,
               huella         CHAR(64)     NOT NULL DEFAULT '',
               resumen        MEDIUMTEXT   NULL,
               KEY idx_cuando (cuando)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    /** El historial de cargas existe donde alguien más que Administración y la planta sube el Excel: el auxiliar (CDU; cuidado 30) o
     *  una cuenta con la casilla «Puede subir el Excel de la base» (ATC; cuidado 55). */
    public static function conHistorialCargas(): bool {
        if (!class_exists('Auth')) require_once __DIR__ . '/Auth.php';
        return Auth::perfilDisponible('AUXILIAR') || CuentasCarga::disponible();
    }
    private static function anotarCarga(PDO $pdo, array $usr, string $origen, string $archivo, ?string $guardado, string $huella, array $resumen): void {
        self::asegurarCargas($pdo);
        $pdo->prepare("INSERT INTO personal_cargas (cuando, usuario, nombre, rol, origen, archivo, excel_guardado, huella, resumen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            ->execute([date('Y-m-d H:i:s', ControlAccesos::ahora()), mb_substr((string)($usr['usuario'] ?? ''), 0, 60), mb_substr((string)($usr['nombre'] ?? ''), 0, 150),
                       mb_substr((string)($usr['rol'] ?? ''), 0, 20), $origen, mb_substr($archivo, 0, 200), $guardado ?: null, $huella,
                       json_encode($resumen, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)]);
    }

    /** PADRON_CARGAS (ADMIN y PLANTA): las últimas cargas de la base (personal.html, «Últimas cargas de la base»). */
    public function cargas(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        if (!self::conHistorialCargas()) return ['status' => 'success', 'cargas' => [], 'disponible' => false];
        self::asegurarCargas($this->pdo);
        $limite = max(1, min(100, (int)($p['limite'] ?? 20)));
        $filas = $this->pdo->query("SELECT id, cuando, usuario, nombre, rol, origen, archivo, excel_guardado, huella, resumen FROM personal_cargas ORDER BY id DESC LIMIT $limite")
                           ->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'success', 'cargas' => array_map(fn($f) => [
            'id' => (int)$f['id'], 'cuando' => (string)$f['cuando'], 'usuario' => (string)$f['usuario'], 'nombre' => (string)$f['nombre'],
            'rol' => (string)$f['rol'], 'auxiliar' => $f['rol'] === 'AUXILIAR', 'origen' => (string)$f['origen'], 'archivo' => (string)$f['archivo'],
            'excel_guardado' => $f['excel_guardado'] !== null ? (string)$f['excel_guardado'] : null, 'huella' => substr((string)$f['huella'], 0, 12),
            'resumen' => json_decode((string)$f['resumen'], true) ?: (object)[]], $filas)];
    }

    /**
     * (Regla sharepoint, CDU) Cuándo se guardó el Excel (`excel_guardado`, la fecha que anota el propio Excel) y, si es ANTES que
     * el último que se cargó, `excel_mas_viejo` con la fecha de aquél: la revisión lo avisa y la copia de Drive no lo carga sola.
     */
    public static function fechaDelExcel(PDO $pdo, ?string $guardado): array {
        if (!$guardado) return ['excel_guardado' => null];
        $s = $pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = 'excel_guardado_cargado'");
        $s->execute();
        $ultimo = (string)($s->fetchColumn() ?: '');
        if ($ultimo > date('Y-m-d H:i:s', ControlAccesos::ahora() + self::GUARDADO_FUTURO_S)) $ultimo = '';   // una fecha en el futuro (de antes de revisarlo) no cuenta
        return ['excel_guardado' => $guardado] + ($ultimo !== '' && strcmp($guardado, $ultimo) < 0 ? ['excel_mas_viejo' => $ultimo] : []);
    }

    /**
     * La copia automática de Drive no guarda sola (solo_seguro) lo que puede ser un error del archivo o cambiar a quién es
     * un ID: el cambio de nombre de alguien de la base (salvo acentos, espacios o puntos: puede ser OTRA persona con ese ID,
     * y el nombre valida cada lectura y liga la asistencia), un cambio en cómo se escribe su ID, y una persona nueva cuyo ID
     * no parece de credencial (letras, más de 6 números o muy arriba del más alto de la base: ¿se movieron las columnas?,
     * ¿un error de dedo?; un ID así haría creíbles lecturas imposibles en la caseta). Lo demás es seguro: personas nuevas
     * con un ID normal (o el que pone el sistema) y los cambios de empresa o cargo. null = se guarda.
     */
    private static function motivoParaRevisar(?array $e, array $x, string $clave, int $maxBase): ?array {
        $r = ['codigo' => $x['codigo'], 'nombre' => $x['nombre'], 'renglon' => $x['renglon']];
        if ($e) {
            if ($e['nombre'] !== $x['nombre'] && self::letras((string)$e['nombre']) !== self::letras($x['nombre']))
                return $r + ['tipo' => 'nombre', 'antes' => (string)$e['nombre'], 'motivo' => 'Cambia el nombre: ' . $e['nombre'] . ' → ' . $x['nombre']];
            if ($e['codigo'] !== $x['codigo'])
                return $r + ['tipo' => 'codigo', 'antes' => (string)$e['codigo'], 'motivo' => 'Cambia cómo se escribe su ID: ' . $e['codigo'] . ' → ' . $x['codigo']];
            return null;
        }
        if (!empty($x['asignado'])) return null;
        if (!ctype_digit($clave) || strlen($clave) > 6)
            return $r + ['tipo' => 'id', 'motivo' => 'El ID ' . $x['codigo'] . ' no parece de credencial'];
        if ($maxBase > 0 && (int)$clave > $maxBase + self::MARGEN_NUEVOS)
            return $r + ['tipo' => 'id', 'motivo' => 'El ID ' . $x['codigo'] . ' es mucho más alto que los de la base (el más alto es el ' . self::idMostrado((string)$maxBase) . ')'];
        return null;
    }

    /** La base completa con sus permisos, en Excel. */
    public function excel(array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $filas = $this->pdo->query("SELECT * FROM personal ORDER BY nombre, clave")->fetchAll(PDO::FETCH_ASSOC);
        $perm = $this->permisosDe(array_column($filas, 'clave'), $usr);
        $todos = $this->pdo->query("SELECT * FROM personal_permisos WHERE activo = 1 ORDER BY creado DESC")->fetchAll(PDO::FETCH_ASSOC);
        $nombres = array_column($filas, 'nombre', 'clave');
        $titulo = ['Control de accesos · Base del personal', 'Generada el ' . date('d/m/Y H:i') . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '')];
        $x = new XlsxSimple();
        $permTxt = fn(string $c): string => implode(', ', array_values(array_unique(array_merge([], ...array_map(fn($q) => $q['nombres'], $perm[$c] ?? [])))));
        // (ATC) con la fecha límite de su IMSS (se vuelve a leer al cargar este mismo Excel: «FECHA LÍMITE IMSS»)
        $lim = Requisitos::limiteImss(); $reqs = $lim ? Requisitos::de($this->pdo) : [];
        $x->hoja('Personal', array_merge(['ID', 'Nombre', 'Empresa', 'Cargo', 'Permisos'], $lim ? ['Fecha límite IMSS'] : []),
            array_map(fn($f) => array_merge([$f['codigo'], $f['nombre'], $f['empresa'], $f['cargo'], $permTxt((string)$f['clave'])],
                                            $lim ? [(string)($reqs[(string)$f['clave']]['vi'] ?? '')] : []), $filas),
            array_merge([9, 38, 30, 24, 40], $lim ? [17] : []), array_merge(['texto', 'texto', 'texto', 'texto', 'texto'], $lim ? ['fecha'] : []), $titulo);
        $x->hoja('Permisos', ['ID', 'Nombre', 'Permiso', 'Datos del equipo o herramienta', 'Vigente hasta', 'Agregado', 'Por', 'Desde'],
            array_map(function ($f) use ($nombres) {
                $q = $this->filaPermiso($f, null);
                return [self::idMostrado((string)$f['clave']), $nombres[$f['clave']] ?? 'No está en la base', implode(', ', $q['nombres']), $q['detalle'],
                        $q['vigencia'], $q['creado'], $q['por'], $q['origen'] === 'caseta' ? 'Caseta' : ($q['origen'] === 'excel' ? 'Lista de Excel' : ($q['origen'] === 'auxiliar' ? 'Auxiliar'
                        : ($q['origen'] === 'dispositivos' ? 'Permisos de dispositivos' : 'Administración')))];
            }, $todos),
            [9, 34, 30, 40, 13, 17, 22, 14], ['texto', 'texto', 'texto', 'texto', 'fecha', 'fechahora', 'texto', 'texto'], $titulo);
        $archivo = 'PERSONAL_' . date('Y-m-d') . '_' . bin2hex(random_bytes(6)) . '.xlsx';
        if (!$x->guardar(Tablero::carpetaReportes() . $archivo)) return ['status' => 'error', 'message' => 'No se pudo guardar el Excel en el servidor.'];
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=personal&f=' . rawurlencode($archivo), 'personas' => count($filas)];
    }
    public static function rutaExcel(string $archivo): ?string {
        if (!preg_match('/^PERSONAL_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.xlsx$/', $archivo)) return null;
        $abs = ControlAccesos::carpeta() . 'reportes/' . $archivo;
        return is_file($abs) ? $abs : null;
    }

    /**
     * Etiquetas con el código QR para imprimir (la planta que lee QR, CDU: qr.html, desde «Personal y permisos»). Cada una trae
     * el texto del QR, lo que se imprime junto y el dibujo del QR (n: módulos por lado; d: un «path» de SVG, un renglón de
     * módulos oscuros seguidos por trazo). El QR de una persona trae su ID como está en la base («00287») o, en la planta con
     * carnet de ingreso (tarjeta.qr.carnet: CDU), el número como va impreso en el carnet («AVBA-0001»); el de una credencial
     * temporal, sus letras y su número («CDU-0100», regla temporal). Corrección de errores alta (H: se lee aunque se raye o se
     * ensucie un poco); con textos así de cortos sigue siendo el QR más chico (21×21 módulos), el que se lee de más lejos.
     *   quien: todos | empresa (empresa: su clave o el nombre) | ids (ids: «287, 412…») | temporales (desde, hasta, digitos)
     *          | asistencia (el personal de AVBA: las credenciales ligadas a los colaboradores del control de asistencia;
     *            planta_id: sólo los de esa planta)
     *   desde_n: de la lista, desde cuál (la página pide de QR_LOTE en QR_LOTE: cada QR cuesta unos milisegundos).
     * Nómina (control de asistencia; en CDU les da su credencial a los colaboradores: Asistencia::credencialesNuevas) sólo
     * imprime los de su personal: quien=asistencia, o unos IDs de ese personal (los demás van en no_son, sin decir de quién son).
     */
    public const QR_LOTE = 300;
    public function etiquetasQr(array $p, array $usr): array {
        $soloAsistencia = !self::puedeAdministrar($usr);
        if ($soloAsistencia && !Asistencia::puedeAdministrar($usr)) return self::sinPermiso();
        if (isset($p['buscar'])) {                      // «Unos IDs»: buscar por nombre mientras se escribe (Nómina, sólo su personal)
            self::asegurarTablas($this->pdo);
            $suyos = $soloAsistencia ? Asistencia::clavesDeColaboradores($this->pdo) : null;
            $gente = [];
            foreach ($this->pdo->query("SELECT clave, codigo, nombre, empresa FROM personal WHERE nombre <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                if ($suyos !== null && !isset($suyos[(string)$f['clave']])) continue;
                $gente[] = ['codigo' => Planta::textoCarnet((string)$f['codigo']), 'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa']];
            }
            return ['status' => 'success'] + self::coincidencias($gente, $p['buscar']);
        }
        $quien = (string)($p['quien'] ?? ($soloAsistencia ? 'asistencia' : 'todos'));
        if ($quien === 'empresas') {                    // para elegir: las empresas de la base, con cuántas personas
            [, $lista] = $soloAsistencia ? [null, []] : self::empresas($this->pdo);
            $r = Temporales::reglas();
            return ['status' => 'success', 'empresas' => $lista, 'planta' => Planta::nombre(), 'solo_asistencia' => $soloAsistencia,
                    'asistencia' => count(Asistencia::clavesDeColaboradores($this->pdo)), 'propios' => Planta::ids()['propios'] !== null,
                    'temporal' => ['prefijo' => (string)$r['prefijos'][0], 'digitos' => (int)$r['digitos'], 'digitosMax' => (int)$r['digitosMax']]];
        }
        if ($soloAsistencia && !in_array($quien, ['asistencia', 'ids'], true)) {
            return ['status' => 'error', 'message' => 'Desde el control de asistencia sólo se imprimen los QR del personal de AVBA.'];
        }
        // El personal de AVBA (las credenciales ligadas a sus colaboradores): la lista de «asistencia» y lo único que Nómina imprime
        $deAsistencia = $quien === 'asistencia' || $soloAsistencia ? Asistencia::clavesDeColaboradores($this->pdo, $quien === 'asistencia' ? (int)($p['planta_id'] ?? 0) : 0) : null;
        $lista = []; $noEstan = []; $noSon = [];
        if ($quien === 'temporales') {
            $r = Temporales::reglas();
            $pre = (string)$r['prefijos'][0];
            $dig = max((int)$r['digitos'], min((int)$r['digitosMax'], (int)($p['digitos'] ?? $r['digitosMax'])));
            $desde = max(0, (int)($p['desde'] ?? 1));
            $hasta = max(0, (int)($p['hasta'] ?? $desde));
            if ($hasta < $desde) [$desde, $hasta] = [$hasta, $desde];
            if ($hasta >= 10 ** $dig) return ['status' => 'error', 'message' => 'Con ' . $dig . ' números, la credencial temporal más alta es la ' . str_repeat('9', $dig) . '.'];
            if ($hasta - $desde + 1 > 1000) return ['status' => 'error', 'message' => 'Hasta 1,000 credenciales temporales a la vez.'];
            for ($i = $desde; $i <= $hasta; $i++) {
                $t = $pre . '-' . str_pad((string)$i, $dig, '0', STR_PAD_LEFT);
                $lista[] = ['texto' => $t, 'titulo' => $t, 'nombre' => 'CREDENCIAL TEMPORAL', 'empresa' => ''];
            }
        } else {
            self::asegurarTablas($this->pdo);
            $filas = $this->pdo->query("SELECT clave, codigo, nombre, empresa FROM personal WHERE nombre <> '' ORDER BY CAST(clave AS UNSIGNED), clave")->fetchAll(PDO::FETCH_ASSOC);
            $emp = $quien === 'empresa' ? self::claveEmpresa(mb_substr((string)($p['empresa'] ?? ''), 0, 150)) : '';
            if ($quien === 'empresa' && $emp === '') return ['status' => 'error', 'message' => 'Elige la empresa.'];
            $pedidos = [];
            if ($quien === 'ids') {
                // Separados por coma o espacio; también de corrido: «10001-10050» (los IDs nuevos de una carga)
                foreach (preg_split('/[\s,;]+/', (string)($p['ids'] ?? ''), -1, PREG_SPLIT_NO_EMPTY) as $x) {
                    if (preg_match('/^(\d{1,9})-(\d{1,9})$/', $x, $m) && (int)$m[2] >= (int)$m[1]) {
                        if ((int)$m[2] - (int)$m[1] >= 3000) return ['status' => 'error', 'message' => 'Hasta 3,000 IDs a la vez.'];
                        for ($n = (int)$m[1]; $n <= (int)$m[2]; $n++) { $k = (string)$n; if (!isset($pedidos[$k])) $pedidos[$k] = self::idMostrado($k); }
                        continue;
                    }
                    $k = ControlAccesos::claveId(self::limpiarId($x));
                    if ($k !== '' && !isset($pedidos[$k])) $pedidos[$k] = mb_substr($x, 0, 20);
                }
                if (!$pedidos) return ['status' => 'error', 'message' => 'Escribe los IDs (separados por coma o espacio).'];
                if (count($pedidos) > 3000) return ['status' => 'error', 'message' => 'Hasta 3,000 IDs a la vez.'];
            }
            $vistos = [];
            foreach ($filas as $f) {
                if ($emp !== '' && self::claveEmpresa((string)$f['empresa']) !== $emp) continue;
                if ($pedidos && !isset($pedidos[(string)$f['clave']])) continue;
                $vistos[(string)$f['clave']] = 1;
                if ($deAsistencia !== null && !isset($deAsistencia[(string)$f['clave']])) { if ($pedidos) $noSon[] = $pedidos[(string)$f['clave']]; continue; }
                // Con carnet de ingreso (CDU), el QR y la etiqueta llevan el número como va impreso en el carnet («AVBA-0001»)
                $t = Planta::textoCarnet((string)$f['codigo']);
                $lista[] = ['texto' => $t, 'titulo' => Planta::idPropio((string)$f['clave']) ? 'QR AVBA ' . $f['codigo'] : ($t !== (string)$f['codigo'] ? $t : 'ID ' . $f['codigo']),
                            'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa']];
            }
            // Nómina no sabe quién está en la base: un ID que no es de su personal va con los que no son, esté o no en la base
            foreach ($pedidos as $k => $x) if (!isset($vistos[$k])) { if ($soloAsistencia) $noSon[] = $x; else $noEstan[] = $x; }
        }
        $total = count($lista);
        $desdeN = max(0, (int)($p['desde_n'] ?? 0));
        $lote = array_slice($lista, $desdeN, self::QR_LOTE);
        if ($lote) {
            if (function_exists('set_time_limit')) @set_time_limit(120);
            foreach ($lote as &$e) $e += self::caminoQr($e['texto']);
            unset($e);
        }
        return ['status' => 'success', 'etiquetas' => $lote, 'total' => $total, 'desde_n' => $desdeN,
                'siguiente' => $desdeN + count($lote) < $total ? $desdeN + count($lote) : null, 'no_estan' => array_slice($noEstan, 0, 200),
                'no_son' => array_slice($noSon, 0, 200), 'planta' => Planta::nombre()];
    }

    /**
     * Los CARNETS DE INGRESO para enmicar (carnets.html; sólo la planta con carnet de ingreso, tarjeta.qr.carnet: CDU; cuidado 41).
     * Pedido del usuario: «Necesito que desde la plataforma se puedan generar los carnets con el diseño que ya manejamos de manera
     * individual, por rango de fechas, por empresa o todos. Esto desde el perfil de administrador o el administrador de […] plantas.
     * También desde el perfil auxiliar». Hasta ahora se armaban fuera de la plataforma; la página dibuja el MISMO carnet y aquí
     * van los datos de cada uno con su QR ya dibujado (corrección H, como siempre: el QR trae «AVBA-0001»; uno del sistema, «10001»).
     *   {cuantos: 1}: para la pantalla, cuántos hay, las empresas, el día de hoy (del servidor) y cuántos entraron hoy.
     *   quien: todos | empresa (empresa: su clave, la de claveEmpresa) | ids (ids: «AVBA-0001, 0005» o de corrido «0001-0010»)
     *          | fechas (desde, hasta «AAAA-MM-DD»: los que entraron a la base —o cambiaron de carnet: moverDatosDeId— esos días)
     *   orden: numero (por omisión) | empresa (por empresa y, dentro, por número); desde_n: de CARNET_LOTE en CARNET_LOTE.
     * El personal de AVBA con su QR propio (90001…, cuidado 31) no va: su carnet es el verde de Control de asistencia.
     * Administración AVBA, el administrador de la planta y el auxiliar (también en la vista previa: sólo se arma para imprimir).
     */
    public const CARNET_LOTE = 200;
    public function carnetsIngreso(array $p, array $usr): array {
        // (TMZ, el control documental: cuidado 51) el proveedor imprime los de su empresa y la revisión documental, todos
        $doc = class_exists('Documental') && Documental::disponible();
        $prov = $doc && Documental::esProveedor($usr);
        if (!self::puedeCargar($usr) && !$prov && !($doc && Documental::esRevisor($usr)))
            return ['status' => 'error', 'message' => 'Sólo Administración AVBA, el administrador de la planta y el auxiliar imprimen los carnets de ingreso.'];
        $c = Planta::carnet();
        if (!$c) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no hay carnet de ingreso: cada quien entra con la credencial de acceso del cliente.'];
        self::asegurarTablas($this->pdo);
        $hoy = date('Y-m-d', ControlAccesos::ahora());
        $filas = $this->pdo->query("SELECT clave, codigo, nombre, empresa, DATE(creado) AS alta FROM personal WHERE nombre <> '' ORDER BY CAST(clave AS UNSIGNED), clave")->fetchAll(PDO::FETCH_ASSOC);
        if ($prov) {
            $suyas = (new Documental($this->pdo))->clavesDe($usr);
            if ($suyas === null) return ['status' => 'error', 'message' => 'Tu cuenta no tiene una empresa: comunícate con AVBA.'];
            $filas = array_values(array_filter($filas, fn($f) => isset($suyas[(string)$f['clave']])));
        }
        $propios = 0; $base = [];
        foreach ($filas as $f) { if (Planta::idPropio((string)$f['clave'])) $propios++; else $base[] = $f; }
        if (isset($p['buscar'])) {                      // «Uno o unos carnets»: buscar por nombre mientras se escribe (sin el QR propio)
            return ['status' => 'success'] + self::coincidencias(array_map(fn($f) => ['codigo' => Planta::textoCarnet((string)$f['codigo']),
                     'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa']], $base), $p['buscar']);
        }
        if (!empty($p['cuantos'])) {
            [, $empresas] = self::empresas($this->pdo);
            if ($prov) {                                // el proveedor: sólo la suya
                $em = [];
                foreach ($base as $f) { $k = self::claveEmpresa((string)$f['empresa']); $em[$k] = ['clave' => $k, 'nombre' => (string)$f['empresa'], 'personas' => ($em[$k]['personas'] ?? 0) + 1]; }
                $empresas = array_values($em);
            }
            $deHoy = 0;
            foreach ($base as $f) if ((string)$f['alta'] === $hoy) $deHoy++;
            return ['status' => 'success', 'total' => count($base), 'empresas' => $empresas, 'hoy' => $hoy, 'hoy_n' => $deHoy,
                    'propios' => $propios, 'prefijo' => $c['prefijo'], 'planta' => Planta::nombre()] + ($prov ? ['proveedor' => true] : []);
        }
        $quien = (string)($p['quien'] ?? 'todos');
        $pedidos = []; $emp = ''; $desde = ''; $hasta = '';
        if ($quien === 'empresa') {
            $emp = self::claveEmpresa(mb_substr((string)($p['empresa'] ?? ''), 0, 150));
            if ($emp === '') return ['status' => 'error', 'message' => 'Elige la empresa.'];
        } elseif ($quien === 'fechas') {
            $fecha = function ($v) { $v = (string)$v; return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && checkdate((int)substr($v, 5, 2), (int)substr($v, 8, 2), (int)substr($v, 0, 4)) ? $v : ''; };
            $desde = $fecha($p['desde'] ?? ''); $hasta = $fecha($p['hasta'] ?? '') ?: $desde;
            if ($desde === '') return ['status' => 'error', 'message' => 'Elige desde qué día.'];
            if ($hasta < $desde) [$desde, $hasta] = [$hasta, $desde];
        } elseif ($quien === 'ids') {
            // «AVBA-0001» o «0001»; de corrido «0001-0010», «AVBA-0001 a AVBA-0010» o «0001 al 0010»
            $t = preg_replace('/\b' . $c['prefijo'] . '\s*-?\s*/i', '', mb_substr((string)($p['ids'] ?? ''), 0, 20000));
            $t = preg_replace('/(\d+)\s*(?:-|–|a|al|hasta)\s*(\d+)/iu', '$1-$2', $t);
            foreach (preg_split('/[\s,;]+/', (string)$t, -1, PREG_SPLIT_NO_EMPTY) as $x) {
                if (preg_match('/^(\d{1,9})-(\d{1,9})$/', $x, $m)) {
                    [$a, $b] = [(int)$m[1], (int)$m[2]];
                    if ($b < $a) [$a, $b] = [$b, $a];
                    if ($b - $a >= 3000) return ['status' => 'error', 'message' => 'Hasta 3,000 carnets a la vez.'];
                    for ($n = $a; $n <= $b; $n++) { $k = (string)$n; if ($n > 0 && !isset($pedidos[$k])) $pedidos[$k] = Planta::textoCarnet(self::idMostrado($k)); }
                    continue;
                }
                $k = ControlAccesos::claveId(self::limpiarId($x));
                if ($k !== '' && !isset($pedidos[$k])) $pedidos[$k] = ctype_digit($k) ? Planta::textoCarnet(self::idMostrado($k)) : mb_substr($x, 0, 20);
                if (count($pedidos) > 3000) return ['status' => 'error', 'message' => 'Hasta 3,000 carnets a la vez.'];
            }
            if (!$pedidos) return ['status' => 'error', 'message' => 'Escribe el número de su carnet (separados por coma o espacio; de corrido: 0001-0010).'];
        } elseif ($quien !== 'todos') {
            return ['status' => 'error', 'message' => 'Elige de quién son los carnets.'];
        }
        $lista = []; $vistos = []; $noSon = []; $sinIngreso = 0;
        foreach ($filas as $f) {
            $k = (string)$f['clave'];
            if ($pedidos && !isset($pedidos[$k])) continue;
            if ($pedidos) $vistos[$k] = 1;
            if ($emp !== '' && self::claveEmpresa((string)$f['empresa']) !== $emp) continue;
            if ($desde !== '' && ((string)$f['alta'] < $desde || (string)$f['alta'] > $hasta)) continue;
            if (Planta::idPropio($k)) { $sinIngreso++; if ($pedidos) $noSon[] = $pedidos[$k]; continue; }
            $lista[] = ['codigo' => (string)$f['codigo'], 'texto' => Planta::textoCarnet((string)$f['codigo']), 'nombre' => (string)$f['nombre'],
                        'empresa' => (string)$f['empresa'], 'alta' => (string)$f['alta']];
        }
        $noEstan = [];
        foreach ($pedidos as $k => $x) if (!isset($vistos[$k])) $noEstan[] = $x;
        if (($p['orden'] ?? '') === 'empresa') {
            // Por empresa (comparada con claveEmpresa: sin acentos, puntos ni comas) y, dentro, por número; sin empresa al final
            usort($lista, function ($a, $b) {
                $ea = self::claveEmpresa($a['empresa']); $eb = self::claveEmpresa($b['empresa']);
                if (($ea === '') !== ($eb === '')) return $ea === '' ? 1 : -1;
                return strcmp($ea, $eb) ?: (ctype_digit($a['codigo']) && ctype_digit($b['codigo']) ? (int)$a['codigo'] <=> (int)$b['codigo'] : strcmp($a['codigo'], $b['codigo']));
            });
        }
        $total = count($lista);
        $desdeN = max(0, (int)($p['desde_n'] ?? 0));
        $lote = array_slice($lista, $desdeN, self::CARNET_LOTE);
        if ($lote) {
            if (function_exists('set_time_limit')) @set_time_limit(120);
            foreach ($lote as &$e) $e += self::caminoQr($e['texto']);
            unset($e);
        }
        return ['status' => 'success', 'carnets' => $lote, 'total' => $total, 'desde_n' => $desdeN,
                'siguiente' => $desdeN + count($lote) < $total ? $desdeN + count($lote) : null,
                'no_estan' => array_slice($noEstan, 0, 200), 'no_estan_total' => count($noEstan),
                'no_son' => array_slice($noSon, 0, 200), 'propios' => $sinIngreso,
                'desde' => $desde, 'hasta' => $hasta, 'planta' => Planta::nombre()];
    }

    /**
     * Un código QR como un «path» de SVG (cada renglón de cuadritos negros, de corrido): {n: cuadritos por lado, d}. Se dibuja con
     * viewBox="0 0 n n" (más su margen). Corrección de errores H (la más alta: se lee aunque esté rayado o con reflejos) o M (para
     * una dirección larga, que con H saldría muy densa).
     */
    public static function caminoQr(string $texto, string $nivel = 'H'): array {
        require_once __DIR__ . '/lib/qrcode.php';
        $qr = \QRCode::getMinimumQRCode($texto, $nivel === 'M' ? QR_ERROR_CORRECT_LEVEL_M : QR_ERROR_CORRECT_LEVEL_H);
        $n = $qr->getModuleCount(); $d = '';
        for ($r = 0; $r < $n; $r++) {
            for ($c = 0; $c < $n; ) {
                if (!$qr->isDark($r, $c)) { $c++; continue; }
                $s = $c;
                while ($c < $n && $qr->isDark($r, $c)) $c++;
                $d .= 'M' . $s . ' ' . $r . 'h' . ($c - $s) . 'v1H' . $s . 'z';
            }
        }
        return ['n' => $n, 'd' => $d];
    }

    private static function sinPermiso(): array {
        return ['status' => 'error', 'message' => 'Sólo Administración y el administrador de la planta manejan la base del personal.'];
    }
}
