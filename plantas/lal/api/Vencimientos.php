<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — el correo de lo que está por vencer (La Laguna, cuidado 70)

   Un SUA vale 45 días: el día que vence, toda la gente de esa empresa se queda afuera. Sólo se veía al abrir el portal, y el aviso de privacidad
   promete avisar «si está por vencer». Una vez al día, con la primera petición después de las 8:00 (no depende de una tarea programada), cada
   empresa recibe UN correo con lo que vence pronto y lo que acaba de vencer:

     · Cada documento se avisa a lo más cuatro veces: cuando entra en «por vencer» (los días de aviso de su tipo), a 5 días, a 1 día y ya vencido.
       Lo que ya se avisó queda en doc_avisos_vence (documento, etapa).
     · Lo que ya tiene uno nuevo en revisión o aprobado, lo que ya no se pide y lo de quien se dio de baja no se avisa. Ni el SUA de una empresa con puro personal extranjero: no le hace falta (cuidado 74).
     · De un documento médico sólo se dice cuál es y hasta cuándo vale (es lo que la empresa ya ve en su portal).
     · Unos cuantos correos por petición y sin hacer esperar a quien la hizo; si el correo falla, sigue con las demás y ésa se avisa al otro día.
     · En el área de pruebas no sale ninguno: sus empresas son inventadas.
   ══════════════════════════════════════════════════════════════ */

final class Vencimientos {
    public const HORA = 8;                      // desde qué hora se mandan
    private const POR_VEZ = 4;                  // correos por petición
    private const SEGUNDOS = 20;                // y lo más que se trabaja en una
    private const ATRAS = 3;                    // lo que venció hace más días ya no se avisa
    private const LISTA = 40;                   // renglones en un correo
    private const AJUSTE = 'vence_avisos';
    /** Con qué peticiones se revisa: las de todos los días de la caseta, del portal y del control documental */
    private const CON = ['ACCESOS_COPIA', 'ACCESOS_EN_PLANTA', 'DOC_MIO', 'DOC_COLA', 'DOC_EMPRESAS', 'DOC_EMPRESA', 'DOC_MEDICOS', 'TABLERO'];

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $ya = false; if ($ya) return; $ya = true;
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_avisos_vence (
            documento_id INT         NOT NULL,
            etapa        TINYINT     NOT NULL,
            vence        DATE        NOT NULL,
            cuando       DATETIME    NOT NULL,
            PRIMARY KEY (documento_id, etapa, vence)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    }
    /** ¿Se mandan aquí? (en las pruebas de esta computadora sólo si la prueba lo pide) */
    public static function activo(): bool {
        if (!Documental::disponible() || (defined('AREA_PRUEBAS') && AREA_PRUEBAS)) return false;
        return !(defined('MODO_PRUEBAS') && MODO_PRUEBAS && !(defined('AVISOS_VENCE') && AVISOS_VENCE));
    }
    /** Al terminar de contestar una petición (api/index.php): lo de hoy, si todavía falta */
    public static function alTerminar(PDO $pdo, string $accion): void {
        if (!in_array($accion, self::CON, true) || !self::activo() || (int)date('G', ControlAccesos::ahora()) < self::HORA) return;
        register_shutdown_function(static function () use ($pdo): void {
            try {
                if ($pdo->inTransaction()) return;
                $x = new self($pdo); if ($x->hecho()) return;
                @ignore_user_abort(true); @set_time_limit(120);
                if (function_exists('litespeed_finish_request')) litespeed_finish_request();      // quien pidió la página ya tiene su respuesta
                elseif (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
                $x->correr();
            } catch (\Throwable $e) { error_log('[vencimientos] ' . $e->getMessage()); }
        });
    }

    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    /** ['dia', 'hasta' (la última empresa revisada), 'fin', 'espera' (hasta cuándo no se intenta: el correo falla), 'fallas'] */
    private function estado(): array {
        $v = json_decode((string)($this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = '" . self::AJUSTE . "'")->fetchColumn() ?: ''), true);
        return is_array($v) && ($v['dia'] ?? '') === self::hoy() ? $v : ['dia' => self::hoy(), 'hasta' => 0, 'fin' => false, 'espera' => 0, 'fallas' => 0];
    }
    private function guardar(array $e): void {
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([self::AJUSTE, json_encode($e)]);
    }
    public function hecho(): bool { $e = $this->estado(); return !empty($e['fin']) || (int)$e['espera'] > ControlAccesos::ahora(); }

    /** Lo de hoy, a partir de donde se quedó. Regresa cuántos correos salieron */
    public function correr(): int {
        $candado = 'vence_' . substr(md5(defined('DB_NAME') ? (string)DB_NAME : ''), 0, 12);
        $l = $this->pdo->prepare("SELECT GET_LOCK(?, 0)"); $l->execute([$candado]);
        if ((int)$l->fetchColumn() !== 1) return 0;                                // otra petición lo está haciendo
        $n = 0; $t0 = microtime(true);
        try {
            if ($this->hecho()) return 0;
            $e = $this->estado();
            $st = $this->pdo->prepare("SELECT id FROM doc_empresas WHERE activo = 1 AND id > ? ORDER BY id"); $st->execute([(int)$e['hasta']]);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $id) {
                if ($n >= self::POR_VEZ || microtime(true) - $t0 > self::SEGUNDOS) { $this->guardar($e); return $n; }
                $r = $this->empresa((int)$id); $e['hasta'] = (int)$id;
                if ($r === 'enviado') $n++;
                if ($r === 'error' && ++$e['fallas'] % 3 === 0) { $e['espera'] = ControlAccesos::ahora() + 1800; $this->guardar($e); return $n; }      // el correo está fallando: en media hora sigue
                if ($r !== '') $this->guardar($e);
            }
            $e['fin'] = true; $this->guardar($e);
            try { (new Documental($this->pdo))->limpiarSustituidos(); } catch (\Throwable $x) { error_log('[vencimientos] hojas sustituidas: ' . $x->getMessage()); }      // y, ya que es una vez al día, lo que se haya quedado sin borrar
            return $n;
        } finally { $this->pdo->prepare("SELECT RELEASE_LOCK(?)")->execute([$candado]); }
    }

    /** Lo de una empresa que vence pronto o acaba de vencer, sin nada nuevo en camino: [[id, tipo, persona, vence, dias, etapa]] */
    public function de(int $empresaId): array {
        $hoy = self::hoy();
        // El que cuenta es el ÚLTIMO aprobado, aunque valga menos que el de antes (como en Documental::req)
        $st = $this->pdo->prepare("SELECT d.id, d.vence, d.persona_id, t.ambito, t.nombre AS tipo, t.actividad, t.aviso_dias, q.quien, p.nombre AS persona, p.puesto, p.actividades, " . Extranjeros::COLUMNA . "
              FROM doc_documentos d JOIN doc_tipos t ON t.id = d.tipo_id AND t.activo = 1 LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id LEFT JOIN doc_personas p ON p.id = d.persona_id " . Extranjeros::UNE . "
             WHERE d.empresa_id = ? AND d.estado = 'A' AND d.vence IS NOT NULL AND d.vence >= ? AND d.vence <= ? AND (d.persona_id = 0 OR p.activo = 1)
               AND NOT EXISTS (SELECT 1 FROM doc_documentos n WHERE n.empresa_id = d.empresa_id AND n.persona_id = d.persona_id AND n.tipo_id = d.tipo_id AND n.id <> d.id
                                  AND (n.estado = 'P' OR (n.estado = 'A' AND n.id > d.id)))
             ORDER BY d.vence, d.persona_id, t.orden, t.id");
        $st->execute([$empresaId, date('Y-m-d', strtotime($hoy . ' 12:00:00 -' . self::ATRAS . ' days')), date('Y-m-d', strtotime($hoy . ' 12:00:00 +120 days'))]);
        $out = []; [$ext, $dem] = Extranjeros::deEmpresa($this->pdo, $empresaId);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $x) {
            $t = ['nombre' => $x['tipo']] + $x;
            if ((int)$x['persona_id'] ? !Documental::sePide($t, $x) : !Extranjeros::haceFalta($t, $ext, $dem)) continue;     // cambió de puesto, o es extranjero: ya no se le pide
            $dias = (int)round((strtotime($x['vence'] . ' 12:00:00') - strtotime($hoy . ' 12:00:00')) / 86400); $aviso = max(1, (int)$x['aviso_dias']);
            if ($dias > $aviso) continue;
            $out[] = ['id' => (int)$x['id'], 'tipo' => (string)$x['tipo'], 'persona' => (int)$x['persona_id'] ? (string)$x['persona'] : '', 'vence' => (string)$x['vence'], 'dias' => $dias,
                      'etapa' => $dias < 0 ? 0 : ($dias <= 1 ? 1 : ($dias <= 5 ? 2 : 3)), 'menos_ext' => $ext > 0 && !(int)$x['persona_id'] && Extranjeros::quien($t) === Extranjeros::NO];      // menos_ext: a su personal extranjero no lo detiene
        }
        return $out;
    }
    private function empresa(int $id): string {
        $l = $this->de($id); if (!$l) return '';
        // Sale el correo si algo entró en una etapa nueva; y ya que sale, trae todo lo que está por vencer
        $ya = []; $st = $this->pdo->prepare("SELECT documento_id, vence, MIN(etapa) FROM doc_avisos_vence WHERE documento_id IN (" . implode(',', array_column($l, 'id')) . ") GROUP BY documento_id, vence"); $st->execute();
        foreach ($st->fetchAll(PDO::FETCH_NUM) as [$d, $v, $et]) $ya["$d $v"] = (int)$et;
        $nuevo = array_filter($l, fn($x) => !isset($ya[$x['id'] . ' ' . $x['vence']]) || $x['etapa'] < $ya[$x['id'] . ' ' . $x['vence']]);
        if (!$nuevo) return '';
        $st = $this->pdo->prepare("SELECT nombre, correos FROM doc_empresas WHERE id = ?"); $st->execute([$id]); $e = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        $para = array_values(array_filter(preg_split('/[\s,;]+/', (string)($e['correos'] ?? ''), -1, PREG_SPLIT_NO_EMPTY), fn($c) => filter_var($c, FILTER_VALIDATE_EMAIL)));
        if (!$para) return '';                                                     // sin correo: lo ven AVBA y la planta en «Por vencer o vencidos»
        $sub = $this->pdo->prepare("SELECT COUNT(*) FROM doc_empresas WHERE padre_id = ? AND activo = 1"); $sub->execute([$id]);
        [$asunto, $dentro, $texto] = self::correo((string)$e['nombre'], $l, (int)$sub->fetchColumn() > 0);
        // Se anota ANTES de mandarlo: si el hosting corta el proceso a medio envío, ese aviso se pierde (queda el de la etapa que sigue), pero no se repite en cada petición de la tableta
        $ins = $this->pdo->prepare("INSERT IGNORE INTO doc_avisos_vence (documento_id, etapa, vence, cuando) VALUES (?, ?, ?, ?)"); $puestos = [];
        foreach ($l as $x) { $ins->execute([$x['id'], $x['etapa'], $x['vence'], date('Y-m-d H:i:s', ControlAccesos::ahora())]); if ($ins->rowCount()) $puestos[] = $x; }
        $r = (new Correo($this->pdo))->avisoDocumental(['rol' => 'SISTEMA', 'usuario' => '', 'nombre' => 'La plataforma'], $para, $asunto, 'Documentos por vencer', $dentro, $texto, array_column($l, 'id'), 'vencimientos');
        if (!$r['ok']) {                                                           // no salió: se avisa al otro día
            $del = $this->pdo->prepare("DELETE FROM doc_avisos_vence WHERE documento_id = ? AND etapa = ? AND vence = ?");
            foreach ($puestos as $x) $del->execute([$x['id'], $x['etapa'], $x['vence']]);
            return 'error';
        }
        return 'enviado';
    }
    /** «en 5 días», «mañana», «hoy es el último día», «venció ayer» */
    public static function cuando(int $d): string {
        if ($d < 0) return $d === -1 ? 'venció ayer' : 'venció hace ' . -$d . ' días';
        return $d === 0 ? 'hoy es el último día' : ($d === 1 ? 'mañana es el último día' : 'en ' . $d . ' días');
    }
    /** [asunto, html, texto] */
    public static function correo(string $empresa, array $l, bool $subs = false): array {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); $n = count($l); $ven = count(array_filter($l, fn($x) => $x['dias'] < 0)); $por = $n - $ven;
        $deE = array_values(array_unique(array_map(fn($x) => $x['tipo'], array_filter($l, fn($x) => $x['persona'] === '' && $x['dias'] >= 0)))); $deEv = array_values(array_unique(array_map(fn($x) => $x['tipo'], array_filter($l, fn($x) => $x['persona'] === '' && $x['dias'] < 0))));
        $docs = fn(int $k) => $k === 1 ? '1 documento' : $k . ' documentos';
        $asunto = ($ven ? ($ven === 1 ? 'Venció 1 documento' : 'Vencieron ' . $ven . ' documentos') . ($por ? ' y ' . ($por === 1 ? '1 está' : $por . ' están') . ' por vencer' : '') : $docs($por) . ' por vencer') . ' · Planta ' . Planta::nombrePublico(false);
        $url = defined('SITE_URL') ? rtrim((string)SITE_URL, '/') . '/proveedor.html' : '';
        $regla = 'El día después de que un documento vence, la caseta ya no deja pasar a quien ampara. Sube el nuevo antes: AVBA' . (class_exists('DocMedicos') ? ' (o el servicio médico, si es médico)' : '') . ' tiene que alcanzar a revisarlo.';
        $otras = $subs ? ', ni el de las empresas que subcontrataste' : ''; $deE1 = array_filter($l, fn($x) => $x['persona'] === '' && ($deEv ? $x['dias'] < 0 : true));
        if ($deE1 && !array_filter($deE1, fn($x) => empty($x['menos_ext']))) $otras .= ' (a tu personal extranjero eso no lo detiene)';      // el SUA (cuidado 74)
        $toda = $deEv ? implode(' y ', $deEv) . ($deEv && count($deEv) > 1 ? ' ya vencieron' : ' ya venció') . ' y es de la empresa: mientras no se apruebe el nuevo, nadie de tu personal entra' . $otras . '.'
              : ($deE ? implode(' y ', $deE) . (count($deE) > 1 ? ' son' : ' es') . ' de la empresa: si ' . (count($deE) > 1 ? 'vencen' : 'vence') . ', nadie de tu personal entra' . $otras . '.' : '');
        $filas = array_slice($l, 0, self::LISTA); $mas = $n - count($filas);
        $dentro = '<p style="margin:0 0 10px">Hola, <b>' . $h(rtrim($empresa, '. ')) . '</b>. ' . ($ven && !$por ? 'Se ' . ($ven === 1 ? 'venció este documento' : 'vencieron estos documentos') : ($n === 1 ? 'Este documento está por vencer' : 'Estos documentos están por vencer' . ($ven ? ' o ya vencieron' : '')))
                . ' en la planta ' . $h(Planta::nombrePublico()) . '.</p>'
                . ($toda !== '' ? '<p style="margin:0 0 10px;padding:10px 12px;background:#FDECEC;color:#9B1C1C;border-radius:6px"><b>' . $h($toda) . '</b></p>' : '')
                . '<table cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:14px;margin:0 0 12px"><tr style="background:#0C447C;color:#ffffff;text-align:left"><th>Documento</th><th>Vence</th></tr>';
        foreach ($filas as $x) $dentro .= '<tr style="border-bottom:1px solid #dfe5ef;vertical-align:top"><td><b>' . $h($x['tipo']) . '</b><br><span style="color:#5a6072">' . $h($x['persona'] !== '' ? $x['persona'] : 'De la empresa') . '</span></td>'
                . '<td style="white-space:nowrap">' . $h(Documental::dmy($x['vence'])) . '<br><span style="color:' . ($x['dias'] <= 1 ? '#9B1C1C' : '#8A5A00') . '"><b>' . $h(self::cuando($x['dias'])) . '</b></span></td></tr>';
        $dentro .= '</table>' . ($mas > 0 ? '<p style="margin:0 0 10px">Y ' . $mas . ' más: los ves todos en tu portal.</p>' : '') . '<p style="margin:0 0 10px">' . $h($regla) . '</p>'
                . ($url !== '' ? '<p style="margin:0">Súbelos en tu portal: <a href="' . $h($url) . '">' . $h($url) . '</a></p>' : '');
        $texto = $asunto . "\n\n" . ($toda !== '' ? $toda . "\n\n" : '') . implode("\n", array_map(fn($x) => '· ' . $x['tipo'] . ' (' . ($x['persona'] !== '' ? $x['persona'] : 'de la empresa') . '): ' . Documental::dmy($x['vence']) . ', ' . self::cuando($x['dias']), $filas))
               . ($mas > 0 ? "\nY $mas más, en tu portal." : '') . "\n\n" . $regla . ($url !== '' ? "\n\nSúbelos en tu portal: $url" : '');
        return [$asunto, $dentro, $texto];
    }
}
