<?php
/* ══════════════════════════════════════════════════════════════
   LAS EMPRESAS SUBCONTRATADAS (cuidado 65; sólo LAL)

   Pedido del usuario (29/12/2026): «las empresas pueden subcontratar empresas… debo subir el REPSE y la documentación del SUA de [la principal], y también la
   subcontratación debe cumplir con toda esa documentación para que no haya la discrepancia. La empresa subcontratada tendrá sus empleados y aparecerán en su SUA, y la
   empresa principal también tendrá a su personal y deben aparecer en su SUA, y así con todos los documentos que tengan esas coincidencias».

   Cada empresa es una empresa completa: sus documentos, su personal y su cuenta. doc_empresas.padre_id dice quién la contrató (NULL: la planta, directo). De ahí sale:
   · a la gente de la subcontratada se le exigen sus documentos, los de SU empresa y los de la que la contrató (y la que contrató a ésa…): Documental::dcArriba;
   · a cada quien se le busca sólo en el SUA y la carta de su empresa; si no viene ahí pero sí en los de otra de la misma cadena, se dice en cuál (Documental::cruce);
   · un documento a nombre de otra empresa de la cadena no es de ésta (Documental::juzgar).
   A la gente de la principal no le afecta lo que le falte a la subcontratada.

   Aquí sólo quién contrató a quién. $m es el mapa de las empresas: [id => {id, nombre, rfc, padre_id, activo}].
   ══════════════════════════════════════════════════════════════ */
final class Subcontratos {
    public const NIVELES = 4;                    // cuántas empresas puede tener una cadena, contando a la que contrató la planta
    public const MAX = 30;                       // subcontratadas de una empresa

    public static function mapa(PDO $pdo): array {
        $m = [];
        foreach ($pdo->query("SELECT id, nombre, rfc, padre_id, activo FROM doc_empresas")->fetchAll(PDO::FETCH_ASSOC) as $e)
            $m[(int)$e['id']] = ['id' => (int)$e['id'], 'nombre' => (string)$e['nombre'], 'rfc' => (string)$e['rfc'], 'padre_id' => (int)$e['padre_id'], 'activo' => (int)$e['activo'] === 1];
        return $m;
    }
    /** La que la contrató, la que contrató a ésa… (de la más cercana a la que contrató la planta) */
    public static function arriba(array $m, int $id): array {
        $r = []; $ya = [$id => true]; $p = $m[$id]['padre_id'] ?? 0;
        while ($p && isset($m[$p]) && !isset($ya[$p])) { $ya[$p] = true; $r[] = $m[$p]; $p = $m[$p]['padre_id']; }
        return $r;
    }
    /** Las que contrató directamente */
    public static function directas(array $m, int $id): array { return array_values(array_filter($m, fn($e) => $e['padre_id'] === $id && $e['id'] !== $id)); }
    /** Las que contrató, las que contrataron ésas… */
    public static function abajo(array $m, int $id): array {
        $r = []; $ya = [$id => true]; $cola = [$id];
        while ($cola) foreach (self::directas($m, array_shift($cola)) as $e) if (!isset($ya[$e['id']])) { $ya[$e['id']] = true; $r[] = $e; $cola[] = $e['id']; }
        return $r;
    }
    /** Las demás activas de su cadena, hacia arriba y hacia abajo: donde se busca a quien no aparece en lo suyo */
    public static function cadena(array $m, int $id): array { return array_values(array_filter(array_merge(self::arriba($m, $id), self::abajo($m, $id)), fn($e) => $e['activo'])); }
    /** ¿Se puede decir que $padre contrató a $id (0: una empresa nueva)? '' si sí; si no, por qué */
    public static function problema(array $m, int $id, int $padre): string {
        if (!$padre) return '';
        if (!isset($m[$padre])) return 'La empresa que la contrató no existe.';
        if ($padre === $id) return 'Una empresa no se puede subcontratar a sí misma.';
        if (!$m[$padre]['activo'] && ($m[$id]['padre_id'] ?? 0) !== $padre) return '«' . $m[$padre]['nombre'] . '» está desactivada: actívala antes de ponerla como la que contrató.';
        $abajo = $id ? self::abajo($m, $id) : [];
        if (in_array($padre, array_column($abajo, 'id'), true)) return 'No se puede: «' . $m[$padre]['nombre'] . '» está subcontratada por ésta.';
        $hondo = 0;                                                             // cuántas empresas quedarían en la cadena más larga
        foreach (array_column($abajo, 'id') as $x) $hondo = max($hondo, count(self::arriba($m, $x)) - count(self::arriba($m, $id)));
        if (count(self::arriba($m, $padre)) + 2 + $hondo > self::NIVELES) return 'Hasta ' . self::NIVELES . ' empresas en una misma cadena de subcontratación.';
        if (($m[$id]['padre_id'] ?? 0) !== $padre && count(self::directas($m, $padre)) >= self::MAX) return 'Hasta ' . self::MAX . ' empresas subcontratadas por cada una.';
        return '';
    }
    /** El nombre corto, para decir de quién es un documento: sin «S.A. de C.V.» y a lo más 40 letras */
    public static function corto(string $n): string {
        $c = trim((string)preg_replace('/[\s,]+(S\.?\s*A\.?\s*P\.?\s*I\.?|S\.?\s*A\.?\s*S\.?|S\.?\s*A\.?|S\.?\s*(DE\s+)?R\.?\s*L\.?|S\.?\s*C\.?|A\.?\s*C\.?)(\s+DE\s+C\.?\s*V\.?)?\s*$/iu', '', trim($n)), " ,.\t");
        if (mb_strlen($c) < 2) $c = trim($n);
        return mb_strlen($c) > 40 ? rtrim(mb_substr($c, 0, 39)) . '…' : $c;
    }
}
