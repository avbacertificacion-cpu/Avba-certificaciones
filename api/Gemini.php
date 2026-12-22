<?php
/* ══════════════════════════════════════════════════════════════
   GEMINI (Google): lee los documentos del control documental (sólo la planta con él: TMZ; cuidado 51).
   Pedido del usuario (21/12/2026): «Debemos conectar la API de Gemini para que analice los documentos de manera automática».

   Aquí sólo está la conexión: la clave, el modelo y mandar las hojas de un documento con lo que se quiere saber. Qué se le pregunta y qué
   se decide con lo que contesta está en api/Documental.php («El análisis automático»): Gemini dice QUÉ DICE el documento (de quién es, su
   fecha, su CURP…) y el servidor lo compara con lo registrado.

   · La clave la escribe Administración AVBA en Control documental (nunca va en el repositorio ni regresa a la página: sólo sus últimos 4).
     En la base queda cifrada (AES-256-GCM con una llave que sale del config.php de la planta): una copia de la base sola no la enseña.
     También puede ir en config.php (GEMINI_API_KEY), que manda.
   · Va en el encabezado x-goog-api-key, nunca en la dirección (así no queda en los registros de nadie).
   · El modelo se elige solo: el «flash» más nuevo que esa clave puede usar; si Google lo retira (404), se vuelve a elegir.
   · Lo que se manda: las hojas y el nombre del documento que se pide. Nunca el nombre, la CURP ni la empresa registrados.
   ══════════════════════════════════════════════════════════════ */

class Gemini
{
    private const URL = 'https://generativelanguage.googleapis.com';
    private const ESPERA = 75;                          // segundos que se espera a que conteste
    public const MAX_BYTES = 14 * 1048576;              // las hojas de un documento (en base64 crecen un tercio y Google acepta 20 MB)
    private PDO $pdo;

    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    /* ── La configuración (ca_ajustes) ── */
    private function ajuste(string $k): string {
        $st = $this->pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?");
        $st->execute([$k]);
        $v = $st->fetchColumn();
        return $v === false ? '' : (string)$v;              // «0» (apagada) es un valor
    }
    public function poner(string $k, string $v): void {
        $ahora = date('Y-m-d H:i:s', ControlAccesos::ahora());
        $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = VALUES(actualizado)")
                  ->execute([$k, mb_substr($v, 0, 255), $ahora]);
    }
    private static function llave(): string { return hash('sha256', 'gemini|' . (defined('DB_PASS') ? DB_PASS : '') . '|' . (defined('DB_NAME') ? DB_NAME : ''), true); }
    private static function cifrar(string $t): string {
        $iv = random_bytes(12); $tag = '';
        $c = openssl_encrypt($t, 'aes-256-gcm', self::llave(), OPENSSL_RAW_DATA, $iv, $tag);
        return base64_encode($iv . $tag . $c);
    }
    private static function descifrar(string $t): string {
        $b = (string)base64_decode($t, true);
        if (strlen($b) < 29) return '';
        return (string)openssl_decrypt(substr($b, 28), 'aes-256-gcm', self::llave(), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16));
    }
    private function clave(): string {
        if (defined('GEMINI_API_KEY') && trim((string)GEMINI_API_KEY) !== '') return trim((string)GEMINI_API_KEY);
        return self::descifrar($this->ajuste('ia_clave'));
    }
    /** ¿Está conectado y encendido? */
    public function activo(): bool { return $this->ajuste('ia_activa') !== '0' && $this->clave() !== ''; }
    /** aviso (AVBA decide) | observa (regresa solo lo que está claramente mal) | aprueba (además aprueba lo que está claramente bien) */
    public function modo(): string { $m = $this->ajuste('ia_modo'); return in_array($m, ['observa', 'aprueba'], true) ? $m : 'aviso'; }
    /** Para la pantalla de Administración (nunca la clave) */
    public function estado(): array {
        $k = $this->clave();
        return ['conectada' => $k !== '', 'activa' => $this->activo(), 'fin' => $k !== '' ? substr($k, -4) : '', 'en_config' => defined('GEMINI_API_KEY') && trim((string)GEMINI_API_KEY) !== '',
                'modelo' => $this->ajuste('ia_modelo'), 'modo' => $this->modo(), 'por' => $this->ajuste('ia_por'), 'fecha' => $this->ajuste('ia_fecha')];
    }
    /** Guarda una clave nueva sólo si Google la acepta. ['ok', 'message'] */
    public function conectar(string $clave, string $quien): array {
        if (!preg_match('/^[A-Za-z0-9_.\-]{20,140}$/', $clave)) return ['ok' => false, 'message' => 'Esa no parece una clave de Gemini: cópiala completa de Google AI Studio.'];
        $m = $this->elegirModelo($clave);
        if (!$m['ok']) return $m;
        $r = $this->pedir($clave, $m['modelo'], ['contents' => [['role' => 'user', 'parts' => [['text' => 'Responde sólo: OK']]]]], 30);
        if (!$r['ok']) return $r;
        $this->poner('ia_clave', self::cifrar($clave));
        $this->poner('ia_modelo', $m['modelo']);
        $this->poner('ia_activa', '1');
        $this->poner('ia_por', $quien);
        $this->poner('ia_fecha', date('Y-m-d H:i:s', ControlAccesos::ahora()));
        return ['ok' => true, 'message' => 'Gemini quedó conectado (modelo ' . $m['modelo'] . ').'];
    }
    public function desconectar(): void { $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave IN ('ia_clave', 'ia_modelo', 'ia_por', 'ia_fecha')"); }

    /* ── Las peticiones ── */
    private static function url(): string { return defined('MODO_PRUEBAS') && MODO_PRUEBAS && defined('GEMINI_URL') ? rtrim((string)GEMINI_URL, '/') : self::URL; }
    /** [código HTTP (0: no contestó), la respuesta] */
    private static function http(string $clave, string $ruta, ?array $cuerpo, int $espera): array {
        $c = curl_init(self::url() . $ruta);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => $espera, CURLOPT_FOLLOWLOCATION => false,
                               CURLOPT_HTTPHEADER => array_merge(['x-goog-api-key: ' . $clave], $cuerpo !== null ? ['Content-Type: application/json'] : [])]);
        if ($cuerpo !== null) curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($cuerpo, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
        $t = curl_exec($c);
        $http = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        curl_close($c);
        return [$t === false ? 0 : $http, is_string($t) ? (json_decode($t, true) ?: []) : []];
    }
    /** El error de Google en español (sin repetir nada de lo que se mandó) */
    private static function falla(int $http, array $r): array {
        $e = (string)($r['error']['status'] ?? '');
        $m = (string)($r['error']['message'] ?? '');
        $t = $http === 0 ? 'Gemini no contestó a tiempo.'
           : (stripos($m, 'API key') !== false || $http === 401 ? 'Google no acepta esa clave: revísala en Google AI Studio.'
           : ($http === 403 ? 'Esa clave no tiene permiso para usar Gemini (revisa su proyecto y sus restricciones en Google AI Studio).'
           : ($http === 429 ? 'Se acabó el límite de uso de esa clave por ahora (revisa el plan y la facturación en Google AI Studio).'
           : ($http >= 500 ? 'Gemini está saturado en este momento.' : 'Gemini no pudo con la petición (' . $http . ($e !== '' ? ', ' . $e : '') . ').'))));
        return ['ok' => false, 'http' => $http, 'message' => $t, 'detalle' => mb_substr($m, 0, 300)];
    }
    /** El «flash» más nuevo que la clave puede usar (primero los terminados; después los de prueba y los «lite»). ['ok', 'modelo' | 'message'] */
    private function elegirModelo(string $clave): array {
        [$http, $r] = self::http($clave, '/v1beta/models?pageSize=1000', null, 20);
        if ($http !== 200) return self::falla($http, $r);
        $mejor = ''; $pts = -1.0;
        foreach ((array)($r['models'] ?? []) as $m) {
            $n = preg_replace('#^models/#', '', (string)($m['name'] ?? ''));
            if (!in_array('generateContent', (array)($m['supportedGenerationMethods'] ?? []), true)) continue;
            if (!preg_match('/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?((?:-preview|-exp)[a-z0-9\-]*|-\d{3})?$/', $n, $x)) continue;
            $p = (float)$x[1] + (empty($x[2]) ? 100 : 0) + (str_starts_with($x[3] ?? '', '-preview') || str_starts_with($x[3] ?? '', '-exp') ? 0 : 1000) + (($x[3] ?? '') === '' ? 0.001 : 0);
            if ($p > $pts) { $pts = $p; $mejor = $n; }
        }
        return $mejor !== '' ? ['ok' => true, 'modelo' => $mejor] : ['ok' => false, 'message' => 'Esa clave no tiene ningún modelo «flash» de Gemini disponible.'];
    }
    /** Una petición (con un reintento si Google está saturado). ['ok', 'texto', 'tokens'] o ['ok' => false, 'http', 'message'] */
    private function pedir(string $clave, string $modelo, array $cuerpo, int $espera = self::ESPERA): array {
        for ($i = 0; ; $i++) {
            [$http, $r] = self::http($clave, '/v1beta/models/' . rawurlencode($modelo) . ':generateContent', $cuerpo, $espera);
            if (($http === 429 || $http >= 500) && $i < 1) { usleep(defined('MODO_PRUEBAS') && MODO_PRUEBAS ? 100000 : 3000000); continue; }
            break;
        }
        if ($http !== 200) return self::falla($http, $r);
        $t = '';
        foreach ((array)($r['candidates'][0]['content']['parts'] ?? []) as $p) if (isset($p['text']) && empty($p['thought'])) $t .= $p['text'];
        if (trim($t) === '') return ['ok' => false, 'http' => 200, 'message' => 'Gemini no quiso o no pudo leer este documento' . (isset($r['promptFeedback']['blockReason']) || isset($r['candidates'][0]['finishReason']) ? ' (' . mb_substr((string)($r['promptFeedback']['blockReason'] ?? $r['candidates'][0]['finishReason']), 0, 40) . ')' : '') . '.'];
        return ['ok' => true, 'texto' => $t, 'tokens' => (int)($r['usageMetadata']['totalTokenCount'] ?? 0)];
    }

    /**
     * Lee las hojas de un documento. $hojas: [['tipo' => jpg|png|webp|pdf, 'ruta' => absoluta]…]; $sistema y $pregunta, lo que se le pide;
     * $esquema, la forma de la respuesta. ['ok', 'datos' (arreglo), 'modelo', 'tokens', 'enviadas'] o ['ok' => false, 'message']
     */
    public function leer(array $hojas, string $sistema, string $pregunta, array $esquema): array {
        $clave = $this->clave();
        if ($clave === '') return ['ok' => false, 'message' => 'Gemini no está conectado.'];
        $partes = []; $peso = 0; $n = 0;
        foreach ($hojas as $h) {
            $b = (int)@filesize($h['ruta']);
            if ($b <= 0 || $peso + $b > self::MAX_BYTES) continue;
            $mime = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'pdf' => 'application/pdf'][$h['tipo']] ?? '';
            if ($mime === '') continue;
            $partes[] = ['inline_data' => ['mime_type' => $mime, 'data' => base64_encode((string)file_get_contents($h['ruta']))]];
            $peso += $b; $n++;
        }
        if (!$partes) return ['ok' => false, 'message' => 'El documento pesa demasiado para analizarlo.'];
        $partes[] = ['text' => $pregunta];
        $cuerpo = ['systemInstruction' => ['parts' => [['text' => $sistema]]], 'contents' => [['role' => 'user', 'parts' => $partes]],
                   'generationConfig' => ['responseMimeType' => 'application/json', 'responseSchema' => $esquema]];
        $modelo = $this->ajuste('ia_modelo');
        if ($modelo === '') {
            $m = $this->elegirModelo($clave);
            if (!$m['ok']) return $m;
            $this->poner('ia_modelo', $modelo = $m['modelo']);
        }
        $r = $this->pedir($clave, $modelo, $cuerpo);
        if (!$r['ok'] && $r['http'] === 404) {                                  // Google retiró ese modelo: el más nuevo de ahora
            $m = $this->elegirModelo($clave);
            if (!$m['ok']) return $m;
            $this->poner('ia_modelo', $modelo = $m['modelo']);
            $r = $this->pedir($clave, $modelo, $cuerpo);
        }
        if (!$r['ok'] && $r['http'] === 400 && stripos((string)($r['detalle'] ?? ''), 'API key') === false) {
            unset($cuerpo['generationConfig']['responseSchema']);              // si no acepta la forma, la pregunta ya la describe
            $r = $this->pedir($clave, $modelo, $cuerpo);
        }
        if (!$r['ok']) return $r;
        $t = trim((string)preg_replace('/^```(?:json)?\s*|\s*```$/i', '', trim($r['texto'])));
        $d = json_decode($t, true);
        if (!is_array($d)) return ['ok' => false, 'message' => 'Gemini contestó algo que no se pudo leer.'];
        return ['ok' => true, 'datos' => $d, 'modelo' => $modelo, 'tokens' => $r['tokens'], 'enviadas' => $n];
    }
}
