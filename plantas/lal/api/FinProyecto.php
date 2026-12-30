<?php
/* ══════════════════════════════════════════════════════════════
   AL TERMINAR EL PROYECTO DE UNA EMPRESA (cuidado 68; sólo LAL)

   El aviso de privacidad (cuidado 66), con las palabras del usuario: «una vez validada la información y capturados los títulos y vigencias, esta queda en un archivo muerto y
   congelado hasta el término del proyecto donde se procede a su eliminación y solo se guardan los registros». Y el derecho de cancelación de cada persona (ARCO).

   · QUIÉN: sólo Administración AVBA, escribiendo ELIMINAR y su contraseña. No se puede deshacer.
   · SE ELIMINA de la empresa: las hojas de todos sus documentos (también las de los que se reemplazaron), lo que se leyó de ellas —con lo de salud—, la lista de nombres del SUA y de la
     carta, las notas del servicio médico y de la empresa, los motivos, la CURP y el NSS de su gente, y sus datos de contacto. Queda desactivada: su cuenta y su gente ya no entran.
   · SE CONSERVA: de quién era cada documento, su título, su fecha y su vigencia, quién lo validó y cuándo (doc_documentos con estado «E»), el nombre, el puesto y el número de cada
     persona (un QR nunca pasa a otra) y sus entradas y salidas. Y quién eliminó, cuándo y cuánto (doc_eliminados).
   · DE UNA PERSONA (cancelación): lo mismo, sólo lo suyo; se da de baja. Lo de su empresa (el SUA, la carta) no se toca: es de la empresa.
   · Si la empresa regresa, se reactiva y sube todo otra vez: un documento eliminado ya no cuenta como aprobado.
   ══════════════════════════════════════════════════════════════ */
final class FinProyecto {
    public const PALABRA = 'ELIMINAR';
    private const MOTIVO = 'Se eliminó al terminar el proyecto';
    private const MOTIVO_PERSONA = 'Se eliminó a petición de la persona';

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_eliminados (
            id INT AUTO_INCREMENT PRIMARY KEY,
            empresa_id INT NOT NULL,
            persona_id INT NOT NULL DEFAULT 0,
            cuando DATETIME NOT NULL,
            por VARCHAR(150) NOT NULL DEFAULT '',
            usuario VARCHAR(50) NOT NULL DEFAULT '',
            documentos INT NOT NULL DEFAULT 0,
            hojas INT NOT NULL DEFAULT 0,
            bytes BIGINT NOT NULL DEFAULT 0,
            KEY idx_empresa (empresa_id, persona_id)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    /** Los documentos de los que se habla: los de la empresa o sólo los de una persona */
    private static function de(int $personaId): string { return 'd.empresa_id = ?' . ($personaId ? ' AND d.persona_id = ?' : ''); }
    private static function con(int $empresaId, int $personaId): array { return $personaId ? [$empresaId, $personaId] : [$empresaId]; }

    /** Lo que hay guardado: cuántos documentos tienen archivo, cuántas hojas y cuánto pesan; las personas que lo tienen (su CURP o su NSS también cuentan) */
    public static function que(PDO $pdo, int $empresaId, int $personaId = 0): array {
        $st = $pdo->prepare("SELECT COUNT(DISTINCT d.id) documentos, COUNT(h.id) hojas, COALESCE(SUM(h.bytes), 0) bytes FROM doc_documentos d JOIN doc_hojas h ON h.documento_id = d.id WHERE " . self::de($personaId));
        $st->execute(self::con($empresaId, $personaId)); $a = array_map('intval', $st->fetch(PDO::FETCH_ASSOC));
        $st = $pdo->prepare("SELECT COUNT(*) FROM doc_documentos d WHERE d.estado = 'A' AND " . self::de($personaId)); $st->execute(self::con($empresaId, $personaId)); $a['validados'] = (int)$st->fetchColumn();
        $st = $pdo->prepare("SELECT COUNT(*) personas, COALESCE(SUM(activo = 1), 0) activas, COALESCE(SUM(curp <> '' OR nss <> ''), 0) datos FROM doc_personas WHERE empresa_id = ?" . ($personaId ? ' AND id = ?' : ''));
        $st->execute(self::con($empresaId, $personaId));
        return $a + array_map('intval', $st->fetch(PDO::FETCH_ASSOC));
    }
    /** La última vez que se eliminó lo de esta empresa (o de esta persona): [cuando, por, documentos, hojas] o null */
    public static function ultima(PDO $pdo, int $empresaId, int $personaId = 0): ?array {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT cuando, por, documentos, hojas FROM doc_eliminados WHERE empresa_id = ? AND persona_id = ? ORDER BY id DESC LIMIT 1"); $st->execute([$empresaId, $personaId]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return $f ? ['cuando' => (string)$f['cuando'], 'por' => (string)$f['por'], 'documentos' => (int)$f['documentos'], 'hojas' => (int)$f['hojas']] : null;
    }

    /** Elimina lo de la empresa (o sólo lo de una persona). $carpeta: la de los archivos (ControlAccesos::carpeta()). Regresa lo que se eliminó y cuántos archivos no se pudieron borrar */
    public static function eliminar(PDO $pdo, int $empresaId, int $personaId, string $por, string $usuario, string $ahora, string $carpeta, string $sub): array {
        self::asegurar($pdo); GastoLectura::asegurar($pdo); $w = self::de($personaId); $a = self::con($empresaId, $personaId); $que = self::que($pdo, $empresaId, $personaId);
        $motivo = $personaId ? self::MOTIVO_PERSONA : self::MOTIVO;
        $corre = function (string $sql, array $x) use ($pdo): void { $pdo->prepare($sql)->execute($x); };
        // Lo que guarda datos suyos en otras partes: la bitácora de los correos («Documento rechazado · Antidoping de…») y las tomas de presión. Sus tablas se preparan antes: crear una dentro cerraría la transacción
        Correo::asegurar($pdo); Medico::asegurar($pdo);
        $st = $pdo->prepare("SELECT codigo FROM doc_personas WHERE codigo <> '' AND empresa_id = ?" . ($personaId ? ' AND id = ?' : '')); $st->execute($a);
        $claves = array_values(array_unique(array_map(fn($c) => ControlAccesos::claveId((string)$c), $st->fetchAll(PDO::FETCH_COLUMN))));
        $pdo->beginTransaction();
        try {
            $pdo->prepare("SELECT id FROM doc_empresas WHERE id = ? FOR UPDATE")->execute([$empresaId]);      // una marca «sí cumple» o un documento que llega en este momento, después
            $st = $pdo->prepare("SELECT h.ruta, h.mini FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE $w"); $st->execute($a); $rutas = $st->fetchAll(PDO::FETCH_NUM);
            foreach (['doc_hojas', 'doc_analisis', 'doc_huellas', 'doc_lista', 'doc_lista_si', 'doc_lista_no', 'doc_medico_notas'] as $t) $corre("DELETE x FROM $t x JOIN doc_documentos d ON d.id = x.documento_id WHERE $w", $a);
            if ($personaId) foreach (['si', 'no'] as $x) $corre("DELETE FROM doc_lista_$x WHERE persona_id = ?", [$personaId]);
            $corre("UPDATE correos_envios c JOIN doc_documentos d ON c.tipo = 'documental' AND FIND_IN_SET(d.id, REPLACE(REPLACE(c.items, '[', ''), ']', '')) SET c.para = '', c.asunto = 'Aviso de un documento que ya se eliminó', c.error = '' WHERE $w", $a);
            // Los renglones con su CURP y su NSS que se copiaron del SUA, del REPSE y de la carta de su empresa
            if ($personaId) $corre("UPDATE doc_lista l JOIN doc_documentos d ON d.id = l.documento_id JOIN doc_personas p ON p.id = ? AND ((p.curp <> '' AND l.curp = p.curp) OR (p.nss <> '' AND l.nss = p.nss)) SET l.curp = '', l.nss = '' WHERE d.empresa_id = ?", [$personaId, $empresaId]);
            $corre("DELETE x FROM doc_extranjeros x JOIN doc_personas p ON p.id = x.persona_id WHERE p.empresa_id = ?" . ($personaId ? ' AND p.id = ?' : ''), $a);      // si es extranjero tampoco es un registro (cuidado 74): si regresa, se marca otra vez
            // Sus tomas de presión se quedan sólo como números, para los reportes: sin nombre, número, puesto ni observaciones
            foreach (array_chunk($claves, 200) as $k) $corre("UPDATE medico_tomas SET nombre = '', codigo = '', clave = '', cargo = '', observaciones = '' WHERE clave IN (" . implode(',', array_fill(0, count($k), '?')) . ")", $k);
            // Lo validado queda como registro (E); lo demás, quitado. El orden importa: MySQL usa el estado ya cambiado en los renglones que siguen
            $corre("UPDATE doc_documentos d SET d.nota = IF(d.esperados = 0 AND d.estado IN ('A', 'E'), d.nota, ''), d.motivo = IF(d.estado IN ('A', 'E'), '', ?), d.automatica = '', d.estado = IF(d.estado IN ('A', 'E'), 'E', 'X') WHERE $w", array_merge([$motivo], $a));
            $corre("UPDATE doc_personas SET curp = '', nss = '', baja_por = " . ($personaId ? '?' : 'IF(activo = 1, ?, baja_por)') . ", baja = IF(activo = 1, ?, baja), activo = 0, cambiado = ?, cambiado_por = ? WHERE empresa_id = ?" . ($personaId ? ' AND id = ?' : ''),
                   array_merge([$personaId ? 'AVBA: ' . $por : $por, $ahora, $ahora, $por], $a));      // la persona que pidió que se borraran sus datos, aunque ya la hubiera dado de baja su empresa: ella no la regresa sola (Documental::bajaDe)
            if (!$personaId) {
                $corre("UPDATE doc_empresas SET activo = 0, contacto = '', correos = '', telefono = '', nota = '', cambiado = ?, cambiado_por = ? WHERE id = ?", [$ahora, $por, $empresaId]);
                $corre("UPDATE correos_envios c JOIN doc_documentos d ON c.tipo = 'vencimientos' AND FIND_IN_SET(d.id, REPLACE(REPLACE(c.items, '[', ''), ']', '')) SET c.para = '', c.error = '' WHERE d.empresa_id = ?", [$empresaId]);
                $corre("UPDATE correos_envios c JOIN doc_invitaciones i ON c.tipo = 'invitacion' AND c.items = CONCAT('[', i.id, ']') SET c.para = '', c.asunto = 'Invitación a una empresa que ya terminó', c.error = '' WHERE i.empresa_id = ?", [$empresaId]);
                $corre("UPDATE doc_invitaciones SET correo = '', nota = '', envio_error = '' WHERE empresa_id = ?", [$empresaId]);
                $corre("DELETE s FROM sesiones_usuario s JOIN doc_cuentas c ON c.usuario_id = s.usuario_id WHERE c.empresa_id = ?", [$empresaId]);
            }
            $corre("INSERT INTO doc_eliminados (empresa_id, persona_id, cuando, por, usuario, documentos, hojas, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                   [$empresaId, $personaId, $ahora, $por, $usuario, $que['documentos'], $que['hojas'], $que['bytes']]);
            $pdo->commit();
        } catch (\Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
        // Los archivos, ya con la base en regla: si algo falla aquí, ya nadie los puede abrir y queda anotado cuáles faltan
        $quedan = 0;
        foreach ($rutas as $r) foreach ($r as $rel) {
            if ($rel === '' || strpos($rel, '..') !== false || strncmp($rel, "$sub/", strlen($sub) + 1) !== 0) continue;
            if (is_file($carpeta . $rel) && !@unlink($carpeta . $rel)) { $quedan++; error_log('[fin de proyecto] no se pudo borrar ' . $rel); }
        }
        if (!$personaId) $quedan += self::vaciar($carpeta . "$sub/$empresaId");      // y lo que hubiera quedado suelto en su carpeta
        return $que + ['quedan' => $quedan];
    }
    /** Borra una carpeta con todo lo que tenga. Regresa cuántos archivos no se pudieron borrar */
    private static function vaciar(string $dir): int {
        if (!is_dir($dir) || is_link($dir)) return 0;
        $n = 0;
        foreach (scandir($dir) ?: [] as $x) {
            if ($x === '.' || $x === '..') continue;
            if (is_dir("$dir/$x") && !is_link("$dir/$x")) $n += self::vaciar("$dir/$x"); elseif (!@unlink("$dir/$x")) { $n++; error_log('[fin de proyecto] no se pudo borrar ' . $x); }
        }
        @rmdir($dir);
        return $n;
    }
}
