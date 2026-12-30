<?php
/* ══════════════════════════════════════════════════════════════
   CUÁNTO SE LLEVA GASTADO EN LEER (cuidado 69; sólo LAL)

   El usuario (29/12/2026): «Veo que ya se gastaron muchos tokens de Gemini llevo casi 70 pesos gastados en puras pruebas». Hasta ese día sólo se guardaba la última lectura de cada
   documento: las que se repetían, las pruebas del modelo y las del área de pruebas no se veían en ningún lado. Aquí se apunta CADA petición que Google contesta (y cobra), con lo que se
   mandó y lo que contestó, y con los precios de api/precios-lectura.json se calcula cuánto es en pesos, aproximado. Lo ve sólo Administración, en «Lectura automática» (gemini.html).

   EL MISMO ARCHIVO NO SE PAGA DOS VECES: si las mismas hojas ya se leyeron para ese mismo tipo de documento (otra persona, otra empresa, o lo volvieron a subir igual), se usa lo que ya se había
   copiado y se compara con quien toca. «Leer otra vez» sí vuelve a leer. Al lector nunca se le dice de quién debería ser, así que lo que copia es lo mismo.

   EL LÍMITE AL MES, en pesos (ia_tope_mes): al llegar, se deja de leer y los documentos se revisan a mano, hasta el mes siguiente o hasta que Administración lo suba. 0: sin límite.
   ══════════════════════════════════════════════════════════════ */
final class GastoLectura {
    public const TOPE_MES = 500;                 // pesos al mes si Administración no pone otro
    public const TOPE_MAX = 100000;
    public const QUE = ['documento' => 'Documentos de una hoja', 'lista' => 'SUA y carta responsiva', 'medico' => 'Documentos médicos', 'prueba' => 'Pruebas del modelo', 'gratis' => 'Listas que leyó la plataforma, sin costo'];

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS ia_lecturas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            cuando DATETIME NOT NULL,
            modelo VARCHAR(60) NOT NULL DEFAULT '',
            que VARCHAR(12) NOT NULL DEFAULT '',
            documento_id INT NOT NULL DEFAULT 0,
            entrada INT NOT NULL DEFAULT 0,
            salida INT NOT NULL DEFAULT 0,
            pesos DECIMAL(10,4) NOT NULL DEFAULT 0,
            KEY idx_cuando (cuando)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_huellas (documento_id INT NOT NULL PRIMARY KEY, huella CHAR(64) NOT NULL, KEY idx_huella (huella)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    private static function precios(): array {
        static $p = null;
        return $p ??= (array)json_decode((string)@file_get_contents(__DIR__ . '/precios-lectura.json'), true) + ['dolar' => 18, 'modelos' => [], 'otro' => [4, 20]];
    }
    /** En pesos, aproximado */
    public static function pesos(string $modelo, int $entrada, int $salida): float {
        $p = self::precios(); [$e, $s] = $p['otro'];
        foreach ($p['modelos'] as $x) if (stripos($modelo, (string)$x[0]) !== false) { [$e, $s] = [$x[1], $x[2]]; break; }
        return ($entrada * (float)$e + $salida * (float)$s) / 1e6 * (float)$p['dolar'];
    }
    /** ¿Se sabe lo que cobra ESE modelo? (sus nombres completos, en «conocidos»: el precio de uno que todavía no salía no se puede adivinar por su apellido) */
    public static function conocido(string $modelo): bool { return in_array($modelo, (array)(self::precios()['conocidos'] ?? []), true); }
    /** Lo que cuesta un documento de una hoja, en centavos, para escoger el modelo (null: no se sabe cuánto cobra) */
    public static function centavos(string $modelo): ?float { return self::conocido($modelo) ? round(100 * self::pesos($modelo, 2000, 300), 2) : null; }
    /** ¿Se puede cambiar solo de $hoy a $nuevo sin gastar más? Sólo si se sabe su precio y una hoja no cuesta más que con el de ahora (cuidado 73) */
    public static function noMasCaro(string $nuevo, string $hoy): bool { return self::conocido($nuevo) && self::pesos($nuevo, 2000, 600) <= self::pesos($hoy, 2000, 600) * 1.05; }
    /** Una lista que leyó la plataforma sin mandarla a nadie (LectorPdf, cuidado 73): se apunta en cero, para que se vea; no cuenta para el límite del día */
    public static function gratis(PDO $pdo, int $documentoId, string $ahora): void {
        try { self::asegurar($pdo); $pdo->prepare("INSERT INTO ia_lecturas (cuando, modelo, que, documento_id) VALUES (?, '', 'gratis', ?)")->execute([$ahora, $documentoId]); } catch (\Throwable $x) { error_log('[lectura] ' . $x->getMessage()); }
    }
    /** Una petición que Google contestó. $uso: su usageMetadata; lo que «piensa» también se cobra, como salida. Si no se puede apuntar, la lectura sigue */
    public static function apuntar(PDO $pdo, string $modelo, array $uso, string $que, int $documentoId, string $ahora): void {
        try {
            self::asegurar($pdo);
            $e = (int)($uso['promptTokenCount'] ?? 0); $s = (int)($uso['candidatesTokenCount'] ?? 0) + (int)($uso['thoughtsTokenCount'] ?? 0); $t = (int)($uso['totalTokenCount'] ?? 0);
            if ($e + $s < $t) $s = $t - $e;                                     // lo que no venga desglosado, con el precio más caro
            $pdo->prepare("INSERT INTO ia_lecturas (cuando, modelo, que, documento_id, entrada, salida, pesos) VALUES (?, ?, ?, ?, ?, ?, ?)")
                ->execute([$ahora, mb_substr($modelo, 0, 60), $que, $documentoId, $e, $s, round(self::pesos($modelo, $e, $s), 4)]);
        } catch (\Throwable $x) { error_log('[lectura] no se apuntó el gasto: ' . $x->getMessage()); }
    }
    /* ── El mismo archivo ── */
    /** La huella de unas hojas con lo que se pregunta de ellas. $hojas: [['ruta' => …]…]; $pregunta: todo lo que cambia la respuesta (sin la fecha de hoy) */
    public static function huella(array $hojas, array $pregunta): string {
        return hash('sha256', implode('|', array_map(fn($h) => (string)@hash_file('sha256', $h['ruta']), $hojas)) . '|' . json_encode($pregunta, JSON_UNESCAPED_UNICODE));
    }
    /** Lo que ya se leyó de esas mismas hojas en otro documento: ['datos', 'salud', 'lista' => [[nombre, nss, curp]…], 'modelo'] o null */
    public static function igual(PDO $pdo, string $huella, int $documentoId): ?array {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT a.documento_id, a.datos, a.modelo FROM doc_huellas h JOIN doc_analisis a ON a.documento_id = h.documento_id AND a.estado = 'ok' WHERE h.huella = ? AND h.documento_id <> ? ORDER BY a.cuando DESC LIMIT 1");
        $st->execute([$huella, $documentoId]); $f = $st->fetch(PDO::FETCH_ASSOC); if (!$f) return null;
        $j = json_decode((string)$f['datos'], true); if (!is_array($j['datos'] ?? null)) return null;
        foreach ((array)($j['hallazgos'] ?? []) as $h) if (preg_match('/^(Sólo se analizaron|Se leyó con la lectura sencilla)/u', (string)($h[1] ?? ''))) return null;      // aquella vez no se leyó completo, o con el modelo de respaldo
        $st = $pdo->prepare("SELECT nombre, nss, curp FROM doc_lista WHERE documento_id = ? ORDER BY n"); $st->execute([(int)$f['documento_id']]);
        return ['datos' => $j['datos'], 'salud' => $j['salud'] ?? null, 'lista' => $st->fetchAll(PDO::FETCH_NUM), 'modelo' => (string)$f['modelo']];
    }
    public static function recordar(PDO $pdo, int $documentoId, string $huella): void {
        self::asegurar($pdo);
        $pdo->prepare("INSERT INTO doc_huellas (documento_id, huella) VALUES (?, ?) ON DUPLICATE KEY UPDATE huella = VALUES(huella)")->execute([$documentoId, $huella]);
    }

    /** Los documentos ya quitados con esas mismas hojas: su lectura ya la tiene el que los sustituyó */
    public static function quitados(PDO $pdo, string $huella): array {
        $st = $pdo->prepare("SELECT h.documento_id FROM doc_huellas h JOIN doc_documentos d ON d.id = h.documento_id AND d.estado = 'X' WHERE h.huella = ?"); $st->execute([$huella]);
        return array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
    }
    public static function olvidar(PDO $pdo, int $documentoId): void { self::asegurar($pdo); $pdo->prepare("DELETE FROM doc_huellas WHERE documento_id = ?")->execute([$documentoId]); }

    /** Cuántas lecturas de documentos se han hecho en un día (también las repetidas): para el límite del día. Las pruebas del modelo no cuentan */
    public static function hechas(PDO $pdo, string $dia): int {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT COUNT(*) FROM ia_lecturas WHERE documento_id > 0 AND que <> 'gratis' AND cuando >= ? AND cuando < ? + INTERVAL 1 DAY"); $st->execute(["$dia 00:00:00", "$dia 00:00:00"]);
        return (int)$st->fetchColumn();
    }
    /** Las de ese día que hizo la plataforma sola, sin costo (cuidado 73) */
    public static function sinCosto(PDO $pdo, string $dia): int {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT COUNT(*) FROM ia_lecturas WHERE que = 'gratis' AND cuando >= ? AND cuando < ? + INTERVAL 1 DAY"); $st->execute(["$dia 00:00:00", "$dia 00:00:00"]);
        return (int)$st->fetchColumn();
    }
    /** Las de una empresa ese día: que una sola no se acabe el límite de todas */
    public static function hechasDe(PDO $pdo, int $empresaId, string $dia): int {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT COUNT(*) FROM ia_lecturas l JOIN doc_documentos d ON d.id = l.documento_id WHERE d.empresa_id = ? AND l.que <> 'gratis' AND l.cuando >= ? AND l.cuando < ? + INTERVAL 1 DAY"); $st->execute([$empresaId, "$dia 00:00:00", "$dia 00:00:00"]);
        return (int)$st->fetchColumn();
    }
    /** Lo de un mes («2026-12»): ['lecturas', 'pesos'] */
    public static function mes(PDO $pdo, string $mes): array {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT COALESCE(SUM(que <> 'gratis'), 0) n, COALESCE(SUM(pesos), 0) p FROM ia_lecturas WHERE cuando >= ? AND cuando < ? + INTERVAL 1 MONTH"); $st->execute(["$mes-01 00:00:00", "$mes-01 00:00:00"]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return ['lecturas' => (int)$f['n'], 'pesos' => round((float)$f['p'], 2)];
    }
    /** Para gemini.html: el mes, el pasado, hoy y en qué se fue */
    public static function resumen(PDO $pdo, string $hoy): array {
        $m = substr($hoy, 0, 7); $antes = date('Y-m', strtotime("$m-01 12:00:00 -1 month")); $r = ['mes' => self::mes($pdo, $m), 'antes' => self::mes($pdo, $antes)];
        $st = $pdo->prepare("SELECT que, COUNT(*) n, SUM(pesos) p FROM ia_lecturas WHERE cuando >= ? GROUP BY que ORDER BY p DESC"); $st->execute(["$m-01 00:00:00"]);
        $r['en'] = array_map(fn($f) => ['que' => self::QUE[$f['que']] ?? 'Otras', 'lecturas' => (int)$f['n'], 'pesos' => round((float)$f['p'], 2)], $st->fetchAll(PDO::FETCH_ASSOC));
        $st = $pdo->prepare("SELECT COALESCE(SUM(que <> 'gratis'), 0) n, COALESCE(SUM(pesos), 0) p FROM ia_lecturas WHERE cuando >= ?"); $st->execute(["$hoy 00:00:00"]); $f = $st->fetch(PDO::FETCH_ASSOC);
        return $r + ['hoy' => ['lecturas' => (int)$f['n'], 'pesos' => round((float)$f['p'], 2)], 'desde' => (string)($pdo->query("SELECT MIN(cuando) FROM ia_lecturas")->fetchColumn() ?: '')];
    }
}
