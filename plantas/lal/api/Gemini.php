<?php
/* ══════════════════════════════════════════════════════════════
   GEMINI (Google): lee los documentos del control documental (sólo la planta con él: TMZ; cuidado 51).
   Pedido del usuario (21/12/2026): «Debemos conectar la API de Gemini para que analice los documentos de manera automática».

   Aquí sólo está la conexión: la clave, el modelo y mandar las hojas de un documento con lo que se quiere saber. Qué se le pregunta y qué
   se decide con lo que contesta está en api/Documental.php («El análisis automático»): Gemini dice QUÉ DICE el documento (de quién es, su
   fecha, su CURP…) y el servidor lo compara con lo registrado.

   EL APARTADO (gemini.html, sólo Administración AVBA). Pedido del usuario (22/12/2026): «necesito que crees un apartado donde yo pueda
   ingresar los datos de Gemini a mi API y los datos adicionales sin tener que entrar en el servidor de Hostinger y editar el config. Y
   necesito que ese apartado esté actualizado, ya que Gemini normalmente cambia los nombres de sus modelos, y con eso ya me ha pasado que
   anteriormente no funciona. Vamos a utilizar algún modelo básico y vamos a hacer el de paga».

   · La clave la escribe Administración AVBA ahí (nunca va en el repositorio ni regresa a la página: sólo sus últimos 4). En la base queda
     cifrada (AES-256-GCM con una llave que sale de los datos de la base en config.php): una copia de la base sola no la enseña; si un día
     cambia la contraseña de la base, hay que volver a pegarla ('ilegible'). GEMINI_API_KEY en config.php sólo cuenta si ahí no hay ninguna.
   · Va en el encabezado x-goog-api-key, nunca en la dirección (así no queda en los registros de nadie).
   · NINGÚN NOMBRE DE MODELO ESTÁ ESCRITO AQUÍ: la lista se le pide a Google con la clave (modelos). ia_eleccion: 'basico' (por omisión: el
     «Flash-Lite» más nuevo, el más barato), 'preciso' (el «Flash» más nuevo) o 'fijo' (uno que escogió Administración: ia_fijo). En
     automático, una vez al día se ve si Google sacó uno más nuevo y, si el que se usa ya no existe (404), se cambia en ese momento —también
     el fijo—, sin que nadie tenga que entrar: queda el aviso (ia_cambio). Un modelo sólo se empieza a usar si PASA LA PRUEBA: leer la foto de
     un documento de ejemplo (api/lib/gemini_ejemplo.png): la lista trae modelos de voz, de dibujar o que esa cuenta no puede usar.
   · QUÉ MODELO LEE CADA COSA (cuidado 73). El económico, casi todo. El SUA, la carta responsiva y el antidoping también empiezan con él, y el PRECISO —que cobra 5 veces más por hoja y 3 por lo que
     contesta— sólo entra si no bastó: no aparece alguien de los registrados, o algo salió mal (lo decide Documental::analizar1). El certificado médico, siempre el preciso. ia_lista: 'ahorro' (así, por omisión), 'siempre' (él) o
     'mismo' (nunca). Medido el 29/12/2026 con un SUA inventado de 300 personas, escaneado y chueco: el económico copió bien 9 de cada 10 nombres; el preciso, los 300. Un SUA que viene como PDF con
     letras ni siquiera llega aquí: lo lee la plataforma (LectorPdf).
   · Lo que se manda: las hojas y el nombre del documento que se pide. Nunca el nombre, la CURP ni la empresa registrados.
   · Lo que cuesta: cada petición se apunta (api/GastoLectura.php, cuidado 69) y al llegar al límite del mes se deja de leer.
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/GastoLectura.php';

class Gemini
{
    private const URL = 'https://generativelanguage.googleapis.com';
    private const ESPERA = 75;                          // segundos que se espera a que conteste
    private const ESPERA_LISTA = 170;                   // una lista de cientos de nombres tarda en copiarse (300: de 35 a 65 segundos)
    private const RESPUESTA = 8000;                     // lo más que puede contestar de un documento, en tokens (uno normal, de 200 a 1,500): un modelo a veces se traba repitiendo y cobraría hasta 65,000
    private const RESPUESTA_LISTA = 40000;              // y de una lista: unas 1,800 personas
    public const MAX_BYTES = 14 * 1048576;              // las hojas de un documento (en base64 crecen un tercio y Google acepta 20 MB)
    public const TOPE = 600;                            // documentos por día si Administración no pone otro (Google cobra cada uno)
    public const TOPE_MAX = 5000;
    private const REVISAR_H = 24;                       // cada cuánto se ve si hay un modelo más nuevo
    private const PRUEBAS = 6;                          // cuántos modelos se prueban, a lo más, antes de rendirse
    private const EJEMPLO = __DIR__ . '/lib/gemini_ejemplo.png';   // «CONSTANCIA DE PRUEBA · Folio: 4827 · 15/12/2026» (inventado)
    private const FOLIO = '4827';
    public const NO_ABRE = 'El archivo no se pudo abrir: puede estar dañado o pedir contraseña.';
    public const MUY_LARGO = 'La lista es demasiado larga para leerla de una vez: revísala a mano o pide el documento en dos archivos.';
    public const SIN_PRECISO = 'Hoy no contesta ningún modelo preciso de Google: el SUA y lo médico se leen sólo con el económico.';
    public const NO_ACABO = 'La lectura no terminó bien: revísalo a mano o vuelve a leerlo.';
    private PDO $pdo;
    /** Para qué es la petición que sigue, para apuntar su gasto (GastoLectura, cuidado 69) */
    private string $que = 'prueba';
    private int $doc = 0;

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
    private static function llaveDe(string $pass, string $base): string { return hash('sha256', 'gemini|' . $pass . '|' . $base, true); }
    private static function llave(): string { return self::llaveDe(defined('DB_PASS') ? (string)DB_PASS : '', defined('DB_NAME') ? (string)DB_NAME : ''); }
    private static function cifrar(string $t, string $llave = ''): string {
        $iv = random_bytes(12); $tag = '';
        $c = openssl_encrypt($t, 'aes-256-gcm', $llave !== '' ? $llave : self::llave(), OPENSSL_RAW_DATA, $iv, $tag);
        return base64_encode($iv . $tag . $c);
    }
    private static function descifrar(string $t): string {
        $b = (string)base64_decode($t, true);
        if (strlen($b) < 29) return '';
        return (string)openssl_decrypt(substr($b, 28), 'aes-256-gcm', self::llave(), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16));
    }
    private function clave(): string {
        $k = self::descifrar($this->ajuste('ia_clave'));                        // la del apartado manda
        return $k !== '' ? $k : (defined('GEMINI_API_KEY') ? trim((string)GEMINI_API_KEY) : '');
    }
    private static function ahora(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    /**
     * Las lecturas que ya no están en doc_analisis y sí se cobraron: [hoy, este mes]. Sólo las hay en el área de pruebas, donde «Empezar de nuevo» vacía las tablas
     * (AreaPruebas::vaciar las anota con recordar): sin esto, volver a empezar ponía en cero el tope del día y cualquiera con acceso podía gastar de más (29/12/2026).
     */
    public function previas(): array {
        $x = json_decode($this->ajuste('ia_previas'), true); $hoy = substr(self::ahora(), 0, 10); $f = (string)($x['dia'] ?? '');
        return [$f === $hoy ? (int)($x['hoy'] ?? 0) : 0, substr($f, 0, 7) === substr($hoy, 0, 7) ? (int)($x['mes'] ?? 0) : 0];
    }
    public function recordar(int $hoy, int $mes): void { $p = $this->previas(); $this->poner('ia_previas', (string)json_encode(['dia' => substr(self::ahora(), 0, 10), 'hoy' => $p[0] + $hoy, 'mes' => $p[1] + $mes])); }
    /** basico (el más barato, por omisión) | preciso | fijo (el que escogió Administración) */
    public function eleccion(): string { $e = $this->ajuste('ia_eleccion'); return in_array($e, ['preciso', 'fijo'], true) ? $e : 'basico'; }
    /** Pesos al mes, a lo más (0: sin límite); al llegar se deja de leer (cuidado 69) */
    public function topeMes(): int { $v = $this->ajuste('ia_tope_mes'); return $v === '' ? (defined('AREA_PRUEBAS') && AREA_PRUEBAS ? 100 : GastoLectura::TOPE_MES) : max(0, min((int)$v, GastoLectura::TOPE_MAX)); }
    /** ¿Ya se llegó al límite del mes? */
    public function sinSaldo(): bool { return $this->topeMes() > 0 && GastoLectura::mes($this->pdo, substr(self::ahora(), 0, 7))['pesos'] >= $this->topeMes(); }
    /** Cuántas lecturas se hacen, a lo más, en un día (también las que se repiten: cada una se cobra) */
    public function tope(): int { $n = (int)$this->ajuste('ia_tope'); return $n > 0 ? min($n, self::TOPE_MAX) : self::TOPE; }
    /** ¿Ya se llegó al límite del día? */
    public function lleno(): bool { return GastoLectura::hechas($this->pdo, substr(self::ahora(), 0, 10)) >= $this->tope(); }
    /** «fecha|texto» → ['cuando', 'texto'] o null */
    private function nota(string $k): ?array { $v = explode('|', $this->ajuste($k), 2); return count($v) === 2 && $v[1] !== '' ? ['cuando' => $v[0], 'texto' => $v[1]] : null; }
    private function anotar(string $k, string $texto): void { $this->poner($k, self::ahora() . '|' . mb_substr($texto, 0, 230)); }
    /** Leyó bien: se apunta y se olvida la falla de antes; la del preciso, sólo cuando contesta él ($todo) */
    private function funciono(bool $todo = true): void { $todo = $todo || $this->paraListas() === 'mismo'; $this->poner('ia_ok', self::ahora()); $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave = 'ia_falla'" . ($todo ? '' : " AND valor NOT LIKE '%|" . self::NO_PRECISO . "%'")); }
    /** Para el menú de Administración: lo que está mal ('' si todo va bien o Administración la apagó). (LAL, cuidado 61) También que falta la clave:
     *  aquí leer los documentos es lo principal */
    public function alerta(): string {
        if ($this->ilegible()) return 'Hay que volver a pegar la clave.';
        if ($this->clave() === '') return 'Falta pegar su clave. Mientras, los documentos se revisan a mano.';
        $f = $this->encendida() ? $this->nota('ia_falla') : null;
        if ($this->encendida() && $this->sinSaldo()) return 'Se llegó al límite de gasto del mes ($' . number_format($this->topeMes()) . '): los documentos se revisan a mano. Se cambia en «Límite y uso».';
        if ($this->encendida() && $this->lleno()) return 'Se llegó al límite de lecturas de hoy (' . number_format($this->tope()) . '): los demás documentos se leen mañana. Se cambia en «Límite y uso».';
        return $f ? (self::soloPreciso($f['texto']) ? self::LEE_SIN . $f['texto'] : $f['texto']) : ($this->encendida() && $this->sinPreciso() ? self::LEE_SIN . self::SIN_PRECISO : '');
    }
    /** Así empieza el aviso cuando sí se está leyendo y lo que falta es el modelo preciso: en el menú va en ámbar, no «No está leyendo» */
    public const LEE_SIN = 'Se está leyendo, aunque no del todo bien. ';
    private const NO_PRECISO = 'El modelo preciso no contestó';
    private static function soloPreciso(string $texto): bool { return str_starts_with($texto, self::NO_PRECISO); }
    /** Hay una clave guardada que ya no se puede descifrar (cambió la contraseña de la base en config.php) y ninguna otra */
    private function ilegible(): bool { return $this->ajuste('ia_clave') !== '' && $this->clave() === ''; }
    /** ¿Está conectada y encendida? (aunque se haya llegado a un límite: lo que lee la plataforma, el SUA en PDF, no cuesta y se sigue leyendo) */
    public function encendida(): bool { return $this->ajuste('ia_activa') !== '0' && $this->clave() !== ''; }
    /** ¿Se lee solo? Encendida y sin haber llegado al límite de gasto del mes */
    public function activo(): bool { return $this->encendida() && !$this->sinSaldo(); }
    /** aviso (AVBA decide) | observa (regresa solo lo que está claramente mal) | aprueba (además aprueba lo que está claramente bien) */
    public function modo(): string { $m = $this->ajuste('ia_modo'); return in_array($m, ['observa', 'aprueba'], true) ? $m : 'aviso'; }
    /** Para el apartado de Administración (nunca la clave) */
    public function estado(): array {
        $k = $this->clave();
        return ['conectada' => $k !== '', 'activa' => $this->encendida(), 'fin' => $k !== '' ? substr($k, -4) : '', 'en_config' => $k !== '' && self::descifrar($this->ajuste('ia_clave')) === '',
                'ilegible' => $this->ilegible(), 'modelo' => $k !== '' ? $this->ajuste('ia_modelo') : '', 'eleccion' => $this->eleccion(), 'fijo' => $this->ajuste('ia_fijo'),
                'revisado' => $this->ajuste('ia_revisado'), 'cambio' => $this->nota('ia_cambio'), 'ok' => $this->ajuste('ia_ok'), 'falla' => $k !== '' && ($f = $this->nota('ia_falla')) ? $f + ['parcial' => self::soloPreciso($f['texto'])] : null,
                'lista' => $this->paraListas(), 'modelo_lista' => $k !== '' ? $this->modeloLista(false) : '', 'sin_preciso' => $k !== '' && $this->sinPreciso(), 'tope' => $this->tope(), 'lleno' => $k !== '' && $this->lleno(), 'tope_mes' => $this->topeMes(), 'sin_saldo' => $k !== '' && $this->sinSaldo(), 'nota' => $this->ajuste('ia_nota'), 'modo' => $this->modo(), 'por' => $this->ajuste('ia_por'), 'fecha' => $this->ajuste('ia_fecha')];
    }
    /** Guarda una clave nueva sólo si con ella se puede leer el documento de ejemplo. ['ok', 'message'] */
    public function conectar(string $clave, string $quien, string $eleccion = '', string $fijo = ''): array {
        if (!preg_match('/^[A-Za-z0-9_.\-]{20,200}$/', $clave)) return ['ok' => false, 'message' => 'Esa no parece una clave de Gemini: cópiala completa de Google AI Studio.'];
        $eleccion = $eleccion !== '' ? $eleccion : $this->eleccion();
        $fijo = $fijo !== '' ? $fijo : $this->ajuste('ia_fijo');
        $hoy = $this->elMismo($clave, $eleccion); $m = $hoy !== '' ? ['ok' => true, 'modelo' => $hoy] : $this->escoger($clave, $eleccion, $fijo);
        if (!$m['ok']) return $m;
        $this->poner('ia_clave', self::cifrar($clave));
        $this->poner('ia_activa', '1');
        $this->poner('ia_por', $quien);
        $this->poner('ia_fecha', self::ahora());
        $this->usar($m['modelo'], $eleccion, $fijo);
        return ['ok' => true, 'message' => 'Gemini quedó conectado y leyó bien el documento de ejemplo (modelo ' . $m['modelo'] . ').'];
    }
    /** Cambia el modelo (basico | preciso | fijo + su nombre): se queda sólo si pasa la prueba */
    public function cambiarModelo(string $eleccion, string $fijo = ''): array {
        $clave = $this->clave();
        if ($clave === '') return ['ok' => false, 'message' => 'Primero pega la clave de Google.'];
        if (($hoy = $this->elMismo($clave, $eleccion)) !== '') {
            $this->funciono(!self::lite($hoy));
            return ['ok' => true, 'message' => 'Listo: se sigue usando ' . $hoy . '. Leyó bien el documento de ejemplo.'];
        }
        $m = $this->escoger($clave, $eleccion, $fijo);
        if (!$m['ok']) return $m;
        $this->usar($m['modelo'], $eleccion, $fijo);
        return ['ok' => true, 'message' => 'Listo: se usa ' . $m['modelo'] . '. Leyó bien el documento de ejemplo.'];
    }
    /** La misma elección (se cambió sólo la clave, o cómo se leen las listas): el que se usa, si sigue leyendo bien. Escogerlo otra vez lo cambiaba al más nuevo, que puede costar más, sin que nadie lo pidiera. '': hay que escoger */
    private function elMismo(string $clave, string $eleccion): string {
        $hoy = $this->ajuste('ia_modelo');
        return $eleccion !== 'fijo' && $eleccion === $this->eleccion() && $hoy !== '' && ($eleccion !== 'preciso' || !self::lite($hoy)) && $this->probar($clave, $hoy)['ok'] ? $hoy : '';
    }
    private function escoger(string $clave, string $eleccion, string $fijo): array {
        if ($eleccion !== 'fijo') return $this->elegir($clave, $eleccion);
        $fijo = preg_replace('#^models/#', '', trim($fijo));
        if (!preg_match('/^[a-z0-9][a-z0-9.\-]{2,58}$/i', $fijo)) return ['ok' => false, 'message' => 'Elige un modelo de la lista o escribe su nombre completo, como lo pone Google (por ejemplo, el que empieza con «gemini-»).'];
        $r = $this->probar($clave, $fijo);
        return $r['ok'] ? ['ok' => true, 'modelo' => $fijo] : ['ok' => false, 'http' => $r['http'] ?? 0, 'message' => self::retirado($r) ? 'Google dice que «' . $fijo . '» no existe o ya no se puede usar con esta clave. Elige otro.' : '«' . $fijo . '»: ' . $r['message']];
    }
    private function usar(string $modelo, string $eleccion, string $fijo): void {
        $this->poner('ia_modelo', $modelo);
        $this->poner('ia_eleccion', in_array($eleccion, ['preciso', 'fijo'], true) ? $eleccion : 'basico');
        $this->poner('ia_fijo', $eleccion === 'fijo' ? $modelo : '');
        $this->poner('ia_revisado', self::ahora());
        $this->funciono();
        $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave IN ('ia_cambio', 'ia_sin_opciones')");
    }
    public function desconectar(): void {
        $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave IN ('ia_clave', 'ia_modelo', 'ia_por', 'ia_fecha', 'ia_eleccion', 'ia_fijo', 'ia_revisado', 'ia_cambio', 'ia_ok', 'ia_falla', 'ia_nota', 'ia_lista', 'ia_modelo_lista', 'ia_lista_rev', 'ia_visto', 'ia_sin_opciones')");
    }

    /**
     * El área de pruebas lee con la clave de esta planta (AreaAccesos::ia, cuidado 63; lo enciende Administración): se guarda en SU base ($alla), cifrada con la llave de
     * allá, con los mismos modelos, sin decidir nada sola y con su propio tope al día. false si aquí no hay clave.
     */
    public function prestar(PDO $alla, string $pass, string $base, int $tope, int $topeMes = 0): bool {
        $k = $this->clave(); if ($k === '') return false;
        $otra = new self($alla); $alla->exec("DELETE FROM ca_ajustes WHERE clave LIKE 'ia\\_%'");
        $otra->poner('ia_clave', self::cifrar($k, self::llaveDe($pass, $base)));
        foreach (['ia_eleccion', 'ia_fijo', 'ia_modelo', 'ia_revisado', 'ia_lista', 'ia_modelo_lista', 'ia_lista_rev'] as $x) if (($v = $this->ajuste($x)) !== '') $otra->poner($x, $v);
        foreach (['ia_modo' => 'aviso', 'ia_activa' => '1', 'ia_tope' => (string)$tope, 'ia_tope_mes' => (string)$topeMes, 'ia_por' => 'La planta', 'ia_fecha' => self::ahora()] as $x => $v) $otra->poner($x, $v);
        return true;
    }

    /* ── Las peticiones ── */
    /** La base de datos del hosting cierra una conexión que pasa 20 segundos sin usarse, y copiar 300 nombres tarda más: se perdía la lectura al guardarla (y su candado). Con esto espera */
    private bool $paciente = false;
    private function paciencia(): void {
        if ($this->paciente) return;
        $this->paciente = true;
        try { $this->pdo->exec('SET SESSION wait_timeout = 900'); } catch (\Throwable $e) { error_log('[Gemini] ' . $e->getMessage()); }
    }
    private static function url(): string { return defined('MODO_PRUEBAS') && MODO_PRUEBAS && defined('GEMINI_URL') ? rtrim((string)GEMINI_URL, '/') : self::URL; }
    /** [código HTTP (0: no contestó), la respuesta, ¿se cortó ya trabajándola?] */
    private static function http(string $clave, string $ruta, ?array $cuerpo, int $espera): array {
        $c = curl_init(self::url() . $ruta);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => $espera, CURLOPT_FOLLOWLOCATION => false,
                               CURLOPT_HTTPHEADER => array_merge(['x-goog-api-key: ' . $clave], $cuerpo !== null ? ['Content-Type: application/json'] : [])]);
        if ($cuerpo !== null) curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($cuerpo, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
        // Se cortó cuando Google ya la estaba trabajando (la pudo cobrar), no sólo al agotarse la espera: cuenta como intento. Una falla rápida (sin red) no
        $t0 = microtime(true); $t = curl_exec($c); $tardo = $t === false && microtime(true) - $t0 > min(defined('MODO_PRUEBAS') && MODO_PRUEBAS ? 2 : 20, $espera - 1);
        $http = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        curl_close($c);
        return [$t === false ? 0 : $http, is_string($t) ? (json_decode($t, true) ?: []) : [], $tardo];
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
        // Google no pudo abrir ESE archivo (vacío, dañado, con contraseña): no es una falla de la conexión, y el mensaje sirve a quien lo subió
        $archivo = $http === 400 && preg_match('/(input|process|invalid|corrupt\w*) image|document has|no pages|\bpdf\b|password|encrypt/i', $m) && !preg_match('/media.?resolution|thinking/i', $m);
        return ['ok' => false, 'http' => $http, 'message' => $archivo ? self::NO_ABRE : $t, 'detalle' => mb_substr($m, 0, 300), 'archivo' => (bool)$archivo, 'clave' => !$archivo && (stripos($m, 'API key') !== false || $http === 401)];
    }
    /** Google ya no tiene ese modelo, o esa cuenta no lo puede usar */
    private static function retirado(array $r): bool {
        $h = (int)($r['http'] ?? 0);
        return $h === 404 || $h === 410 || ($h === 400 && (bool)preg_match('/model.*(not found|no longer|retired|deprecated|shut ?down|discontinued)|not supported for generatecontent/i', (string)($r['detalle'] ?? '')));
    }

    /* ── Los modelos ── */
    /**
     * Los modelos que Google ofrece HOY con esa clave y que podrían leer un documento (sin los de voz, de dibujar, de video…).
     * ['ok', 'modelos' => [['id', 'nombre', 'descripcion', 'familia' basico|preciso|otro, 'prueba', 'alias', 'version']…]] o ['ok' => false, …]
     */
    public function modelos(string $clave = ''): array {
        $clave = $clave !== '' ? $clave : $this->clave();
        if ($clave === '') return ['ok' => false, 'message' => 'Primero pega la clave de Google.'];
        $todos = []; $pag = '';
        for ($i = 0; $i < 5; $i++) {
            [$http, $r] = self::http($clave, '/v1beta/models?pageSize=1000' . ($pag !== '' ? '&pageToken=' . rawurlencode($pag) : ''), null, 20);
            if ($http !== 200) return self::falla($http, $r);
            foreach ((array)($r['models'] ?? []) as $m) $todos[] = $m;
            if (($pag = (string)($r['nextPageToken'] ?? '')) === '') break;
        }
        $l = [];
        foreach ($todos as $m) {
            $n = preg_replace('#^models/#', '', (string)($m['name'] ?? ''));
            if (!in_array('generateContent', (array)($m['supportedGenerationMethods'] ?? []), true)) continue;
            if (!str_starts_with($n, 'gemini-') || strlen($n) > 59) continue;
            if (preg_match('/(tts|audio|image|embedding|live|native|robotics|computer|search|research|veo|video|speech|transcri|translat|customtools)/i', $n)) continue;
            $l[] = ['id' => $n, 'nombre' => mb_substr((string)($m['displayName'] ?? ''), 0, 80) ?: $n, 'descripcion' => mb_substr((string)($m['description'] ?? ''), 0, 240),
                    'familia' => str_contains($n, 'lite') ? 'basico' : (preg_match('/flash|hydrogen/', $n) ? 'preciso' : 'otro'),
                    'prueba' => (bool)preg_match('/(preview|exp|thinking-\d)/', $n), 'alias' => str_ends_with($n, '-latest'),
                    'version' => preg_match('/^gemini-(\d+(?:\.\d+)?)/', $n, $x) ? (float)$x[1] : 0.0];
        }
        return ['ok' => true, 'modelos' => $l];
    }
    /**
     * Del mejor al último para una elección. Básico: los «Lite» terminados, después los «Flash»; preciso, al revés. Luego los «-latest» de Google,
     * los de prueba y, si un día Google deja de llamarlos así, cualquier otro menos los caros («pro», «ultra»): peor es dejar de leer.
     * $precio (cuando hay que escoger uno): de los de la misma clase, antes los que se sabe cuánto cobran (cuidado 73)
     */
    public static function ordenar(array $l, string $eleccion, bool $precio = false): array {
        $f = $eleccion === 'preciso' ? ['preciso' => 0, 'basico' => 1, 'otro' => 2] : ['basico' => 0, 'preciso' => 1, 'otro' => 2];
        $l = array_values(array_filter($l, fn($m) => !preg_match('/(^|-)(pro|ultra)(-|$)/', $m['id'])));
        $g = fn($m) => ($m['familia'] === 'otro' ? 100 : 0) + ($m['alias'] ? 10 : ($m['prueba'] ? 20 : 0)) + $f[$m['familia']] + ($precio && !GastoLectura::conocido($m['id']) ? 0.5 : 0);
        usort($l, fn($a, $b) => [$g($a), -$a['version'], strlen($a['id']), $a['id']] <=> [$g($b), -$b['version'], strlen($b['id']), $b['id']]);
        return $l;
    }
    /** El primero de la lista que pasa la prueba. ['ok', 'modelo' | 'http', 'message'] */
    private function elegir(string $clave, string $eleccion, ?array $lista = null): array {
        if ($lista === null) {
            $r = $this->modelos($clave);
            if (!$r['ok']) return $r;
            $lista = self::ordenar($r['modelos'], $eleccion, true);
        }
        if (!$lista) return ['ok' => false, 'http' => 200, 'message' => 'Google no le ofrece a esa clave ningún modelo que lea documentos.'];
        $primera = null;
        foreach (array_slice($lista, 0, self::PRUEBAS) as $m) {
            $r = $this->probar($clave, $m['id']);
            if ($r['ok']) return ['ok' => true, 'modelo' => $m['id']];
            if ($primera === null || self::retirado($primera)) $primera = $r;                 // el motivo que sirve: no «ese modelo ya no existe»
            if (in_array((int)($r['http'] ?? 0), [0, 401, 403], true) || stripos((string)($r['detalle'] ?? ''), 'API key') !== false) return $r;   // con otro modelo sería igual
        }
        return $primera;
    }
    /** Lee el documento de ejemplo con un modelo: así se sabe que existe, que ve fotos y que contesta en la forma que se le pide */
    public function probar(string $clave = '', string $modelo = ''): array {
        $clave = $clave !== '' ? $clave : $this->clave();
        $modelo = $modelo !== '' ? $modelo : $this->ajuste('ia_modelo');
        if ($clave === '') return ['ok' => false, 'message' => 'Primero pega la clave de Google.'];
        $t0 = microtime(true); $que = $this->que; $this->que = 'prueba';         // su gasto se apunta aparte
        $r = $this->preguntar($clave, $modelo, ['contents' => [['role' => 'user', 'parts' => [
                ['inline_data' => ['mime_type' => 'image/png', 'data' => base64_encode((string)file_get_contents(self::EJEMPLO))]],
                ['text' => 'Es el documento de ejemplo. Responde sólo un JSON con «folio» (el número de folio) y «fecha» (la fecha de expedición, dd/mm/aaaa).']]]],
            'generationConfig' => ['responseMimeType' => 'application/json', 'responseSchema' => ['type' => 'OBJECT', 'properties' => ['folio' => ['type' => 'STRING'], 'fecha' => ['type' => 'STRING']], 'required' => ['folio', 'fecha']]]], 40);
        $this->que = $que; $r['ms'] = (int)round(1000 * (microtime(true) - $t0));
        if (!$r['ok']) return $r;
        $leyo = trim((string)($r['datos']['folio'] ?? '')) . ' · ' . trim((string)($r['datos']['fecha'] ?? ''));
        if (!str_contains($leyo, self::FOLIO)) return ['ok' => false, 'http' => 200, 'message' => 'Contestó, pero no leyó bien el documento de ejemplo.'] + $r;
        return ['ok' => true, 'modelo' => $modelo, 'leyo' => mb_substr($leyo, 0, 60)] + $r;
    }
    /** «Probar ahora»: ve si hay uno más nuevo y lee el ejemplo con el que se está usando; si ya no existe, se cambia ahí mismo */
    public function probarAhora(): array {
        $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave = 'ia_sin_opciones'"); $this->revisarModelo(true);
        $this->poner('ia_lista_rev', ''); $this->modeloLista();                 // y el de las listas de personal
        $r = $this->probar();
        if (!$r['ok'] && self::retirado($r)) {
            $m = $this->reemplazar($this->clave(), $this->ajuste('ia_modelo'));
            $r = $m['ok'] ? $this->probar() : $m;
        }
        if ($r['ok']) $this->funciono(); elseif ($this->clave() !== '') $this->anotar('ia_falla', $r['message']);
        return $r;
    }
    /** En automático, una vez al día (o al tocar «Probar ahora»): ¿Google sacó uno más nuevo? Se cambia sólo si pasa la prueba. */
    public function revisarModelo(bool $ya = false): void {
        $clave = $this->clave(); $de = $this->eleccion(); $hoy = $this->ajuste('ia_modelo');
        if ($clave === '' || $de === 'fijo' || $hoy === '') return;
        if (!$ya && $this->ajuste('ia_revisado') > date('Y-m-d H:i:s', ControlAccesos::ahora() - self::REVISAR_H * 3600)) return;
        $this->poner('ia_revisado', self::ahora());                             // antes de preguntar: dos lecturas a la vez no lo hacen doble
        $r = $this->modelos($clave);
        if (!$r['ok']) return;
        $l = self::ordenar($r['modelos'], $de);
        $i = array_search($hoy, array_column($l, 'id'), true);
        $falta = $de === 'preciso' && self::lite($hoy);                         // quedó un Lite porque aquel día los precisos no contestaban: no es el que se escogió
        $mejores = $falta ? array_values(array_filter(self::ordenar($l, $de, true), fn($x) => !self::lite($x['id'])))
                 : ($i === false ? self::ordenar($l, $de, true) : $this->sinGastarMas(array_slice($l, 0, (int)$i), $hoy));      // sólo los que van antes que el de ahora
        if (!$mejores) return;
        $m = $this->elegir($clave, $de, $mejores);
        if (!$m['ok']) return;                                                  // ninguno pasó: se sigue con el de ahora
        $this->poner('ia_modelo', $m['modelo']);
        $this->anotar('ia_cambio', $i === false ? 'Google ya no ofrece «' . $hoy . '»: ahora se usa «' . $m['modelo'] . '».' : 'Google sacó un modelo más nuevo: ahora se usa «' . $m['modelo'] . '» (antes «' . $hoy . '»).');
    }
    /**
     * De los más nuevos que el de hoy, los que no cuestan más (cuidado 73). Cada versión de Google puede cobrar distinto (del Flash-Lite 3.1 al 3.5 subió 67 % lo que contesta) y el cambio era solo: del que
     * no se sabe el precio, sólo se avisa, una vez. Si Google retira el de hoy sí se cambia al que haya: peor es dejar de leer
     */
    private function sinGastarMas(array $nuevos, string $hoy): array {
        $si = array_values(array_filter($nuevos, fn($m) => GastoLectura::noMasCaro($m['id'], $hoy)));
        $x = $nuevos[0] ?? null;
        $vistos = array_filter(explode(',', $this->ajuste('ia_visto')));
        if ($x && !$x['prueba'] && !$x['alias'] && !in_array($x['id'], array_column($si, 'id'), true) && !in_array($x['id'], $vistos, true) && $this->ajuste('ia_cambio') === '') {      // (si hay otro aviso sin leer, éste espera al siguiente día)
            $this->poner('ia_visto', implode(',', array_slice(array_merge([$x['id']], $vistos), 0, 4)));
            $this->anotar('ia_cambio', 'Google sacó «' . $x['id'] . '». Se sigue con «' . $hoy . '», ' . (GastoLectura::conocido($x['id']) ? 'que cuesta menos' : 'porque todavía no se sabe cuánto cobra el nuevo') . '. No tienes que hacer nada.');
        }
        return $si;
    }
    /* ── Lo que trae muchos nombres o viene a mano: el SUA, la carta responsiva y lo médico (cuidados 64, 67 y 73) ── */
    /** ahorro (por omisión: el económico y, sólo si no bastó, el preciso) | siempre (el preciso) | mismo (nunca: el de todos los documentos). El «preciso» que guardaba la pantalla de antes con cada cambio de modelo no cuenta */
    public function paraListas(): string { $l = $this->ajuste('ia_lista'); return in_array($l, ['siempre', 'mismo'], true) ? $l : 'ahorro'; }
    /** ¿Es de los económicos? (los «Lite») */
    private static function lite(string $modelo): bool { return str_contains($modelo, 'lite'); }
    /** ¿Hay uno mejor que el de todos los documentos para volver a leer? (si para todo se usa ya el preciso, o ninguno contesta, no) */
    public function hayPreciso(): bool { return $this->paraListas() !== 'mismo' && ($m = $this->modeloLista()) !== '' && !self::lite($m) && $m !== $this->ajuste('ia_modelo'); }
    /** ¿Hay uno que no sea de los económicos para volver a copiar una lista? $buscar: si hoy no se tiene ninguno, se busca (a lo más, cada hora); si no, sólo dice si vale la pena pedirlo */
    public function hayMejor(bool $buscar = true): bool {
        if ($this->paraListas() === 'mismo') return false;
        $m = $this->modeloLista($buscar);
        return ($m !== '' && !self::lite($m)) || (!$buscar && $this->ajuste('ia_lista_rev') <= date('Y-m-d H:i:s', ControlAccesos::ahora() - 3600));
    }
    /**
     * La lista que copió el económico (o a la que le faltan hojas por buscar: $parte, sirve cualquiera), ¿se puede volver a copiar? 'si' | 'luego': ahora no, porque se llegó a un límite o no contesta ningún
     * preciso; se hace en cuanto se pueda | '': no (está apagada, o Administración pidió usar sólo el económico). $enCurso: es la misma lectura, que ya pasó el límite del día
     */
    public function otraCopia(bool $parte, bool $enCurso = false): string {
        if (!$this->encendida() || (!$parte && $this->paraListas() === 'mismo')) return '';
        return $this->sinSaldo() || (!$enCurso && $this->lleno()) || (!$parte && !$this->hayMejor(false)) ? 'luego' : 'si';
    }
    /** Hoy no hay ningún preciso (Google no lo ofrece o no contesta): las listas y lo médico se leen sólo con el económico. Se avisa */
    private function sinPreciso(): bool { $m = $this->eleccion() === 'preciso' ? $this->ajuste('ia_modelo') : $this->ajuste('ia_modelo_lista'); return $this->paraListas() !== 'mismo' && self::lite($this->ajuste('ia_modelo')) && $m !== '' && self::lite($m); }
    /**
     * Cuál es el preciso. Si para todo se usa ya uno que no es de los económicos, ése. $buscar: elegirlo si falta o si ya pasó un día (si no, el que se tenga). Un «Lite» que quedó en su lugar porque ese día los demás no
     * contestaban no es el preciso: se busca otra vez a la hora, sin fijarse en que «cuesta más»
     */
    private function modeloLista(bool $buscar = true): string {
        $todos = $this->ajuste('ia_modelo');
        if ($this->paraListas() === 'mismo' || $this->eleccion() === 'preciso' || ($this->eleccion() === 'fijo' && !self::lite($todos))) return $todos;
        $m = $this->ajuste('ia_modelo_lista'); $falta = $m === '' || self::lite($m);
        if (!$buscar || $this->ajuste('ia_lista_rev') > date('Y-m-d H:i:s', ControlAccesos::ahora() - ($falta ? 3600 : self::REVISAR_H * 3600))) return $m !== '' ? $m : $todos;
        $this->poner('ia_lista_rev', self::ahora());                            // antes de preguntar: dos lecturas a la vez no lo hacen doble
        $clave = $this->clave(); $r = $this->modelos($clave);
        if ($r['ok']) {
            $l = self::ordenar($r['modelos'], 'preciso'); $i = array_search($m, array_column($l, 'id'), true);
            $mejores = $falta || $i === false ? self::ordenar($l, 'preciso', true) : $this->sinGastarMas(array_slice($l, 0, (int)$i), $m);
            if ($falta && $m !== '') $mejores = array_values(array_filter($mejores, fn($x) => !self::lite($x['id'])));      // el Lite ya se tiene: sólo los precisos
            if ($mejores) {
                $x = $this->elegir($clave, 'preciso', $mejores);
                if ($x['ok']) {
                    if ($m !== '' && $m !== $x['modelo']) $this->anotar('ia_cambio', 'El modelo preciso (listas del personal y documentos médicos) es ahora «' . $x['modelo'] . '» (antes «' . $m . '»).');
                    $this->poner('ia_modelo_lista', $m = $x['modelo']);
                } elseif ($i === false && !$falta) $this->poner('ia_modelo_lista', $m = '');
            }
        }
        return $m !== '' ? $m : $todos;
    }
    /** El que se usaba ya no existe: el siguiente que sirva, en ese momento. '' si no hay */
    private function reemplazar(string $clave, string $viejo): array {
        $de = $this->eleccion();
        if ($de === 'fijo') $de = str_contains($viejo, 'lite') || !str_contains($viejo, 'flash') ? 'basico' : 'preciso';
        $m = $this->elegir($clave, $de);
        if (!$m['ok']) return $m;
        $fijo = $this->eleccion() === 'fijo';
        $this->poner('ia_modelo', $m['modelo']); $this->poner('ia_eleccion', $de); $this->poner('ia_fijo', ''); $this->poner('ia_revisado', self::ahora());
        $this->anotar('ia_cambio', 'Google retiró el modelo «' . $viejo . '»' . ($fijo ? ' que habías elegido' : '') . ': ahora se usa «' . $m['modelo'] . '»' . ($fijo ? ' y se elige solo' : '') . '.');
        return $m;
    }

    /** Una petición (con un reintento si Google está saturado). ['ok', 'texto', 'tokens'] o ['ok' => false, 'http', 'message'] */
    private function pedir(string $clave, string $modelo, array $cuerpo, int $espera = self::ESPERA): array {
        $this->paciencia();
        for ($i = 0; ; $i++) {
            [$http, $r, $tardo] = self::http($clave, '/v1beta/models/' . rawurlencode($modelo) . ':generateContent', $cuerpo, $espera);
            if (($http === 429 || $http >= 500) && $i < 1) { usleep(defined('MODO_PRUEBAS') && MODO_PRUEBAS ? 100000 : 3000000); continue; }
            break;
        }
        if ($tardo) {      // no se sabe cuánto alcanzó a trabajar (se pudo cobrar): se apunta un cálculo, para que cuente en el límite del mes
            $hj = count(array_filter($cuerpo['contents'][0]['parts'] ?? [], fn($p) => isset($p['inline_data'])));
            GastoLectura::apuntar($this->pdo, $modelo, ['promptTokenCount' => 1000 + 1500 * $hj, 'candidatesTokenCount' => intdiv((int)($cuerpo['generationConfig']['maxOutputTokens'] ?? 8000), 4)], $this->que, $this->doc, self::ahora());
        }
        if ($http !== 200) return ['tardo' => $tardo] + self::falla($http, $r);
        GastoLectura::apuntar($this->pdo, $modelo, (array)($r['usageMetadata'] ?? []), $this->que, $this->doc, self::ahora());      // Google ya la cobró, sirva o no lo que contestó
        $t = '';
        foreach ((array)($r['candidates'][0]['content']['parts'] ?? []) as $p) if (isset($p['text']) && empty($p['thought'])) $t .= $p['text'];
        if (($r['candidates'][0]['finishReason'] ?? '') === 'MAX_TOKENS') {      // llegó cortada
            // Se trabó repitiendo lo mismo (comprimido no ocupa nada; una lista de 1,800 personas comprime de 3 a 5 veces): otro modelo sí lo puede leer. Si no, la lista es larga de verdad: pedirla otra vez sólo la cobra de nuevo
            $trabado = strlen($t) > 2000 && strlen((string)gzcompress($t, 1)) * 12 < strlen($t);
            return ['ok' => false, 'http' => 200, 'largo' => !$trabado, 'cortada' => true, 'message' => $espera === self::ESPERA_LISTA && !$trabado ? self::MUY_LARGO : self::NO_ACABO];
        }
        if (trim($t) === '') return ['ok' => false, 'http' => 200, 'message' => 'Gemini no quiso o no pudo leer este documento' . (isset($r['promptFeedback']['blockReason']) || isset($r['candidates'][0]['finishReason']) ? ' (' . mb_substr((string)($r['promptFeedback']['blockReason'] ?? $r['candidates'][0]['finishReason']), 0, 40) . ')' : '') . '.'];
        return ['ok' => true, 'texto' => $t, 'tokens' => (int)($r['usageMetadata']['totalTokenCount'] ?? 0)];
    }

    /**
     * Lee las hojas de un documento. $hojas: [['tipo' => jpg|png|webp|pdf, 'ruta' => absoluta]…]; $sistema y $pregunta, lo que se le pide; $esquema, la forma de la respuesta. $op:
     *   con        'economico' (el de todos los documentos; por omisión) | 'preciso'
     *   lista      trae cientos de nombres: se le espera más
     *   detalle    cuánto se fija en cada hoja, que es lo que se cobra por ella: '' (lo que Google pone: 1,120 por foto y 560 por hoja de PDF) | 'poco' (280: el texto del PDF le llega aparte, sin cobro) | 'mucho' (1,120)
     *   solo       si el preciso no puede, no se lee con el económico (es una segunda lectura: con ése ya se leyó)
     *   que        para apuntar su gasto: documento | lista | medico;   documento   su id
     * ['ok', 'datos' (arreglo), 'modelo', 'con', 'tokens', 'enviadas'] o ['ok' => false, 'message']
     */
    public function leer(array $hojas, string $sistema, string $pregunta, array $esquema, array $op = []): array {
        $op += ['con' => 'economico', 'lista' => false, 'detalle' => '', 'solo' => false, 'que' => 'documento', 'documento' => 0];
        $this->que = $op['que']; $this->doc = (int)$op['documento'];
        try { return $this->leer1($hojas, $sistema, $pregunta, $esquema, $op); } finally { $this->que = 'prueba'; $this->doc = 0; }
    }
    private function leer1(array $hojas, string $sistema, string $pregunta, array $esquema, array $op): array {
        $espera = $op['lista'] ? self::ESPERA_LISTA : self::ESPERA;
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
                   'generationConfig' => ['responseMimeType' => 'application/json', 'responseSchema' => $esquema, 'maxOutputTokens' => $op['lista'] ? self::RESPUESTA_LISTA : self::RESPUESTA]
                                         + (['poco' => ['mediaResolution' => 'MEDIA_RESOLUTION_LOW'], 'mucho' => ['mediaResolution' => 'MEDIA_RESOLUTION_HIGH']][$op['detalle']] ?? [])];
        $this->revisarModelo();
        $modelo = $this->ajuste('ia_modelo'); $r = null; $preciso = '';
        if ($op['con'] === 'preciso' && ($ml = $this->modeloLista()) !== '') {
            $r = $this->preguntar($clave, $ml, $cuerpo, $espera);
            if ($r['ok']) { $this->funciono(!self::lite($ml)); return ['ok' => true, 'datos' => $r['datos'], 'modelo' => $ml, 'con' => self::lite($ml) ? 'economico' : 'preciso', 'tokens' => $r['tokens'], 'enviadas' => $n]; }
            if (!empty($r['largo']) || !empty($r['tardo']) || !empty($r['archivo'])) return $this->noPudo($r);      // con el otro modelo sería igual, y se cobraría otra vez
            if (self::retirado($r)) { $this->poner('ia_lista_rev', ''); $this->poner('ia_modelo_lista', ''); }      // la próxima lista busca otro, aunque Google lo siga anunciando
            if ($op['solo']) return $this->noPudo($r, $ml !== $modelo ? self::NO_PRECISO . ': ' : '');
            if ($ml !== $modelo) { $preciso = $r['message']; $r = null; }           // no pudo: con el de todos los documentos, y se dice
        }
        $r = $r ?? ($modelo !== '' ? $this->preguntar($clave, $modelo, $cuerpo, $espera) : ['ok' => false, 'http' => 404]);
        if (!$r['ok'] && self::retirado($r)) {
            $m = $modelo !== '' ? $this->reemplazar($clave, $modelo) : $this->elegir($clave, $this->eleccion());
            if (!$m['ok']) return $this->noPudo(['http' => 0] + $m);            // no hay modelo que sirva: es de la conexión, no de este documento
            $this->poner('ia_modelo', $modelo = $m['modelo']);
            $r = $this->preguntar($clave, $modelo, $cuerpo, $espera);
        }
        if (!$r['ok']) return $this->noPudo($r);
        $this->funciono(!self::lite($modelo));
        if ($preciso !== '') $this->anotar('ia_falla', self::NO_PRECISO . ' (' . rtrim($preciso, '.') . '): el SUA, la carta y lo médico se leen sólo con el económico.');
        return ['ok' => true, 'datos' => $r['datos'], 'modelo' => $modelo, 'con' => self::lite($modelo) ? 'economico' : 'preciso', 'tokens' => $r['tokens'], 'enviadas' => $n, 'respaldo' => $preciso !== ''];
    }
    /**
     * No se leyó. Se avisa a Administración sólo si es de la conexión, no por ESE archivo (dañado, muy largo) ni por lo que contestó de él. 'servicio': el documento no gasta un intento y se vuelve
     * a pedir solo cuando la conexión vuelva; a uno que agotó la espera sí se le cuenta (cada vez se puede cobrar)
     */
    private function noPudo(array $r, string $quien = ''): array {
        $http = (int)($r['http'] ?? 0);
        if ($http === 400 && empty($r['archivo']) && stripos((string)($r['detalle'] ?? ''), 'API key') === false && $this->ajuste('ia_ok') > date('Y-m-d H:i:s', ControlAccesos::ahora() - 86400)) $r = ['archivo' => true, 'message' => self::NO_ABRE] + $r;      // a los demás sí los lee: es éste
        if (empty($r['archivo']) && $http !== 200) $this->anotar('ia_falla', (!empty($r['clave']) || !$http ? '' : $quien) . $r['message']);      // (la clave, o sin conexión con Google: no es de un modelo)
        return ['ok' => false, 'servicio' => !empty($r['clave']) || ($http !== 200 && $http !== 400 && empty($r['tardo']))] + $r;
    }
    /** Una petición que contesta un JSON. ['ok', 'datos', 'tokens'] o ['ok' => false, 'http', 'message', 'detalle'] */
    private function preguntar(string $clave, string $modelo, array $cuerpo, int $espera = self::ESPERA): array {
        // Copiar lo que dice una hoja no pide razonar, y lo que «piensa» se cobra como respuesta, la parte cara: lo menos que acepta cada familia (el Hydrogen, si no se le dice, piensa «mucho»). Copia igual de
        // bien y tarda la mitad (300 de 300, el 29/12/2026). A uno que no lo acepta, sin eso, y se recuerda para no pedirle dos veces cada hoja
        // unos días (un tropiezo de Google no se queda para siempre). El tope de la respuesta va siempre: más amplio si no se sabe cuánto piensa, que también cuenta
        [$cual, $desde] = array_pad(explode('|', $this->ajuste('ia_sin_opciones'), 2), 2, ''); $sin = $cual === $modelo && $desde > date('Y-m-d H:i:s', ControlAccesos::ahora() - 3 * 86400);
        $quita = function () use (&$cuerpo): void {
            unset($cuerpo['generationConfig']['thinkingConfig'], $cuerpo['generationConfig']['mediaResolution']);
            if (isset($cuerpo['generationConfig']['maxOutputTokens'])) $cuerpo['generationConfig']['maxOutputTokens'] = min(65000, 3 * $cuerpo['generationConfig']['maxOutputTokens']);
        };
        if ($sin) $quita();
        else $cuerpo['generationConfig'] += ['thinkingConfig' => ['thinkingLevel' => self::lite($modelo) ? 'minimal' : 'low']];
        $noAcepta = fn(array $r): bool => !$r['ok'] && $r['http'] === 400 && empty($r['archivo']) && !self::retirado($r) && stripos((string)($r['detalle'] ?? ''), 'API key') === false;
        $r = $this->pedir($clave, $modelo, $cuerpo, $espera);
        if (!$sin && $noAcepta($r)) {
            $quita();
            $r = $this->pedir($clave, $modelo, $cuerpo, $espera);
            if ($r['ok']) $this->poner('ia_sin_opciones', $modelo . '|' . self::ahora());
        }
        if ($noAcepta($r)) {
            unset($cuerpo['generationConfig']['responseSchema']);              // si no acepta la forma, la pregunta ya la describe
            $r = $this->pedir($clave, $modelo, $cuerpo, $espera);
        }
        if (!$r['ok']) return $r;
        $d = json_decode(trim((string)preg_replace('/^```(?:json)?\s*|\s*```$/i', '', trim($r['texto']))), true);
        if (!is_array($d)) return ['ok' => false, 'http' => 200, 'message' => 'Gemini contestó algo que no se pudo leer.', 'tokens' => $r['tokens']];
        return ['ok' => true, 'datos' => $d, 'tokens' => $r['tokens']];
    }
}
