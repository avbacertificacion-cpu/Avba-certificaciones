<?php
/* ═══════════════════════════════════════════════════════════
   CONTROL DE ACCESOS · ¿A QUÉ PLANTA?
   Es lo que abre la dirección corta, gestion.avba.com.mx/controlaccesos/ (.htaccess: DirectoryIndex).

   Pedido del usuario (24/12/2026): «Lo que no me gusta es que tengo que poner la URL completa de CDU, de Tamazunchale, de ATC, pero
   quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas» y «demás que vamos a ir
   agregando».

   Vive en la carpeta de ATC porque ésa es la dirección, pero no es parte de su programa: la entrada de ATC sigue siendo index.html, y
   las tabletas, las ligas entre páginas y los correos nunca usan la dirección corta (la app abre accesos.html).

   · TODAS LAS PLANTAS DEL CLIENTE (pedido del usuario: «Revisa si tienes el listado completo de las plantas de Quantum, y si es así, velas
     agregando al menú, aunque aún no tengamos nada adicional»): las 12 de MENU, con las siglas que usa el cliente. Las instaladas (carpeta
     controlaccesos-<clave> con su config/config.php) van primero y abren la suya; una planta nueva que no esté en MENU sale sola, con el
     «nombre» y el «nombreCompleto» de sus reglas (api/plantas/<clave>.json). De config.php sólo se mira si existe, no se lee.
   · A TODOS LES PARECE QUE LAS DOCE ESTÁN HABILITADAS (pedido del usuario, 24/12/2026: «a los demás que visiten les debe parecer que todo está
     habilitado»): las tarjetas y el mapa son iguales para todas. Cuáles aún no operan sólo lo sabe la cuenta que ya las tiene marcadas
     (cuentas_plantas), con su sesión abierta: lo contesta el servidor (contestar) y el código de la página no lo dice.
   · LA QUE TODAVÍA NO SE INSTALA (?planta=atv): «Que cuando alguien ingrese lo mande al inicio de sesión nada más, aunque no haya usuarios
     registrados ni nada». Su inicio de sesión contesta como el de cualquiera: «Usuario o contraseña incorrectos» o, si la cuenta es buena,
     que no tiene acceso a esa planta. A la que ya la tiene marcada, que está habilitada y todavía no opera. No deja sesión abierta. El día que
     se instale, la misma liga lleva a su inicio de sesión.
   · CÓMO SE VE: «extremadamente atractivo. Visualmente se vea muy impresionante». El mapa, js/plantas-mapa.js; los paisajes, plantas-escenas.php;
     el estilo, css/plantas.css. El detalle y por qué va en capas: docs/archivos/plantas.php.md.
   · CADA QUIEN A SU PLANTA (pedido del usuario: «Ellos no tienen por qué seleccionar una»): si en este navegador hay una sesión abierta
     de alguien que sólo ve una planta —el guardia, el médico—, pasa directo a la suya. El menú es para quien ve varias (Administración,
     el cliente) y para quien todavía no entra. Quién entra lo decide cada planta, con su usuario y su contraseña.
   ═══════════════════════════════════════════════════════════ */
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, must-revalidate');
require __DIR__ . '/plantas-escenas.php';

/** Las plantas del cliente: clave => [siglas, nombre, lugar]. «tmz» es la que el cliente llama CLR: se instaló antes de conocer sus siglas. */
const MENU = [
    'atc' => ['ATC', 'Altamira III y IV', 'Altamira, Tamaulipas'],
    'cdu' => ['CDU', 'Dulces Nombres', 'Pesquería, Nuevo León'],
    'tmz' => ['CLR', 'El Clérigo', 'Tamazunchale, San Luis Potosí'],
    'tmh' => ['TMH', 'Tamazunchale I', 'Tamazunchale, San Luis Potosí'],
    'atv' => ['ATV', 'Altamira V', 'Altamira, Tamaulipas'],
    'etk' => ['ETK', 'Enertek', 'Altamira, Tamaulipas'],
    'nrs' => ['NRS', 'Noreste (Escobedo)', 'El Carmen, Nuevo León'],
    'lal' => ['LAL', 'La Laguna', 'Gómez Palacio, Durango'],
    'tpd' => ['TPD', 'Topolobampo II', 'Ahome, Sinaloa'],
    'tbt' => ['TBT', 'Topolobampo III', 'Ahome, Sinaloa'],
    'bjt' => ['BJT', 'Baja California III', 'Ensenada, Baja California'],
    'lvt' => ['LVT', 'La Venta III', 'Juchitán, Oaxaca'],
];

/** Las plantas del menú, primero las instaladas: [clave, carpeta («» si todavía no se instala), siglas, nombre, lugar]. */
function plantas(string $sitio): array
{
    $l = [];
    foreach (MENU as $clave => [$siglas, $nombre, $lugar]) $l[$clave] = ['clave' => $clave, 'carpeta' => '', 'siglas' => $siglas, 'nombre' => $nombre, 'lugar' => $lugar];
    foreach (glob($sitio . '/controlaccesos*', GLOB_ONLYDIR) ?: [] as $d) {
        if (!preg_match('/^controlaccesos(?:-([a-z0-9]{1,20}))?$/', basename($d), $m)) continue;
        if (!is_file($d . '/config/config.php') || !is_file($d . '/api/index.php')) continue;       // publicada, pero sin instalar
        $clave = $m[1] ?? 'atc';
        if (!isset($l[$clave])) {
            $r = json_decode((string)@file_get_contents($d . '/api/plantas/' . $clave . '.json'), true);
            $texto = fn($k) => is_array($r) && is_string($r[$k] ?? null) ? trim($r[$k]) : '';
            $siglas = $texto('nombre') ?: strtoupper($clave); $nombre = $texto('nombreCompleto');
            $l[$clave] = ['clave' => $clave, 'siglas' => $siglas, 'nombre' => $nombre === $siglas ? '' : $nombre, 'lugar' => ''];
        }
        $l[$clave]['carpeta'] = basename($d);
    }
    return array_merge(array_values(array_filter($l, fn($p) => $p['carpeta'] !== '')), array_values(array_filter($l, fn($p) => $p['carpeta'] === '')));
}
function h(string $t): string { return htmlspecialchars($t, ENT_QUOTES, 'UTF-8'); }

/** Lo que va en la cabeza de las dos páginas. La hoja lleva la fecha del archivo: al cambiarla, ningún equipo se queda con la de antes. */
function cabeza(string $titulo): void
{
    ?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title><?= h($titulo) ?></title>
<link rel="icon" href="assets/logos/avba.png">
<meta name="theme-color" content="#050b22">
<link rel="preload" href="css/fuentes/inter-latin-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="css/plantas.css?v=<?= (int)@filemtime(__DIR__ . '/css/plantas.css') ?>">
<?php
}

/** El inicio de sesión de una planta que todavía no se instala, en su paisaje. Ver «LA QUE TODAVÍA NO SE INSTALA», arriba. */
function entrada(array $p): void
{
    cabeza('Iniciar sesión · Planta ' . $p['siglas'] . ' · Control de Accesos · AVBA');
    ?>
</head>
<body class="entrada" style="<?= h(colores($p['clave'])) ?>">
<?= piezas() ?>

<div class="escena" aria-hidden="true"><?= escena($p['clave']) ?></div>
<header class="barra">
  <span class="marca"><img src="assets/logos/avba.png" alt="AVBA" width="440" height="321"></span>
  <a class="regresa" href="plantas.php">← Elegir otra planta</a>
</header>
<main class="caja"><div>
  <h1>Planta <?= h($p['siglas']) ?></h1>
  <p class="donde"><?= h($p['nombre'] . ' · ' . $p['lugar']) ?></p>
  <form class="vidrio" id="f-login">
    <h2>Iniciar sesión</h2>
    <div class="aviso" id="aviso" hidden role="alert"></div>
    <label for="usuario">Usuario</label>
    <input id="usuario" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="50">
    <label for="password">Contraseña</label>
    <input id="password" type="password" autocomplete="off" required>
    <button id="b-login" type="submit">Entrar</button>
  </form>
</div></main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); }, PLANTA = <?= json_encode($p['siglas'], JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) ?>;
  function decir(r) {
    $('aviso').className = 'aviso ' + (r.titulo ? 'bien' : 'mal'); $('aviso').textContent = '';
    if (r.titulo) { var b = document.createElement('b'); b.textContent = r.titulo; $('aviso').appendChild(b); }
    $('aviso').appendChild(document.createTextNode(r.texto)); $('aviso').hidden = false;
  }
  function pedir(url, datos, token) {
    return fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(datos) }).then(function (r) { return r.json(); });
  }
  $('f-login').addEventListener('submit', function (e) {
    e.preventDefault(); var b = $('b-login'), clave = $('password').value, token = '';
    if (b.disabled) return; b.disabled = true; b.textContent = 'Entrando…'; $('password').value = ''; $('aviso').hidden = true;
    pedir('api/index.php', { action: 'LOGIN', payload: { usuario: $('usuario').value.trim(), password: clave } }).then(function (r) {
      token = r && r.status === 'success' && r.token || '';
      if (token) return pedir(location.href, {}, token);
      return { texto: r && r.codigo !== 'OTRA_PLANTA' && r.message || 'Tu cuenta no tiene acceso a la planta ' + PLANTA + '.' };
    }).then(decir).catch(function () { decir({ texto: navigator.onLine === false ? 'Sin conexión a internet.' : 'No se pudo conectar con el servidor. Inténtalo en un momento.' }); })
      .then(function () { b.disabled = false; b.textContent = 'Entrar'; if (token) pedir('api/index.php', { action: 'LOGOUT' }, token).catch(function () {}); });
  });
})();
</script>
</body>
</html>
<?php
}

/** De las plantas que todavía no se instalan, las que tiene marcadas la cuenta de esa sesión (de ATC, donde viven las que ven varias): sólo a ella
    se le dice que aún no operan. Para cualquier otra, o sin sesión, ninguna. Sólo consulta. */
function porOperar(array $plantas): array
{
    ob_start();                                                        // el config.php del servidor empieza con una marca invisible (BOM): que no salga en la respuesta
    require_once __DIR__ . '/config/config.php';
    foreach (['helpers', 'ControlAccesos', 'Auth'] as $c) require_once __DIR__ . '/api/' . $c . '.php';
    ob_end_clean();
    $token = preg_match('/^Bearer\s+(\S+)$/i', (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''), $m) ? $m[1] : '';
    $pdo = Database::conexion();
    $yo = $token !== '' ? validarToken($pdo, $token) : null;
    if (!$yo || !in_array((string)$yo['rol'], CuentasPlantas::ROLES, true)) return [];
    $ve = CuentasPlantas::plantasDe($pdo, (int)$yo['id']);
    $todas = $yo['rol'] === 'ADMIN' && in_array(CuentasPlantas::TODAS, $ve, true);
    return array_values(array_filter(array_column(array_filter($plantas, fn($p) => $p['carpeta'] === ''), 'clave'), fn($c) => $todas || in_array($c, $ve, true)));
}
/** Lo que se le contesta a una sesión (POST): en el menú, qué dice cada tarjeta; en el inicio de sesión de una planta, si ya la tiene. */
function contestar(array $plantas, ?array $una): void
{
    header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
    try { $faltan = porOperar($plantas); } catch (\Throwable $e) { error_log('[plantas.php] ' . $e->getMessage()); $faltan = []; }
    if (!$una) $r = $faltan ? ['faltan' => $faltan, 'si' => 'En servicio', 'no' => 'Aún no opera'] : ['faltan' => []];
    elseif (in_array($una['clave'], $faltan, true)) $r = ['titulo' => 'Tu cuenta ya está habilitada en ' . $una['siglas'], 'texto' => 'La planta todavía no entra en operación. El día que empiece, aquí mismo vas a entrar con este usuario y esta contraseña.'];
    else $r = ['texto' => 'Tu cuenta no tiene acceso a la planta ' . $una['siglas'] . '.'];
    echo json_encode($r, JSON_UNESCAPED_UNICODE);
}

$plantas = plantas(dirname(__DIR__));
$pregunta = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';

// ── El inicio de sesión de una planta: el suyo si ya está instalada; si no, el de aquí ──
if (isset($_GET['planta'])) {
    $una = array_values(array_filter($plantas, fn($p) => $p['clave'] === $_GET['planta']))[0] ?? null;
    if (!$una || $una['carpeta'] !== '') { header('Location: ' . ($una ? '../' . $una['carpeta'] . '/login.html' : 'plantas.php'), true, 302); exit; }
    if ($pregunta) { contestar($plantas, $una); exit; }
    entrada($una); exit;
}
if ($pregunta) { contestar($plantas, null); exit; }

cabeza('Control de Accesos — elige la planta');
?>
<script>
/* Quien ya entró y sólo ve una planta pasa directo a la suya. Cada planta guarda su sesión con su prefijo: «ca_sesion» (ATC),
   «ca_cdu_sesion»… (conexion/LEEME.md). En la app no hay menú: es de una planta. */
(function () {
  var PLANTAS = <?= json_encode(array_filter(array_column($plantas, 'carpeta', 'clave')), JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_FORCE_OBJECT) ?>;
  try {
    var C = window.Capacitor;
    if (C && C.isNativePlatform && C.isNativePlatform()) { location.replace('index.html'); return; }
    var ahora = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }), suyas = [], ve = false;
    Object.keys(PLANTAS).forEach(function (c) {
      var s = JSON.parse(localStorage.getItem(c === 'atc' ? 'ca_sesion' : 'ca_' + c + '_sesion') || 'null');
      if (!s || !s.token || (s.expira && s.expira < ahora)) return;
      suyas.push(c); if (s.rol === 'ADMIN' || (s.plantas && s.plantas.length)) ve = true;
    });
    if (suyas.length === 1 && !ve) location.replace('../' + PLANTAS[suyas[0]] + '/index.html');
  } catch (e) {}                                   // sin poder saberlo, el menú
})();
</script>
</head>
<body>
<?= piezas() ?>

<header class="hero">
  <div class="mapa" id="mapa" aria-hidden="true"><canvas id="suelo"></canvas><canvas id="luces"></canvas></div>
  <div class="barra">
    <span class="marca"><img src="assets/logos/avba.png" alt="AVBA" width="440" height="321"></span>
    <a class="regresa" href="../">← Todas las plataformas</a>
  </div>
  <div class="titulo">
    <h1>Control de Accesos</h1>
    <p>¿A qué planta quieres entrar?</p>
  </div>
</header>
<main class="wrap">
  <ul class="grid">
<?php foreach ($plantas as $i => $p): $ya = $p['carpeta'] !== ''; ?>
    <li style="--i:<?= $i ?>"><a class="planta" href="<?= h($ya ? '../' . $p['carpeta'] . '/index.html?planta=' . $p['clave'] : 'plantas.php?planta=' . $p['clave']) ?>" data-clave="<?= h($p['clave']) ?>" style="<?= h(colores($p['clave'])) ?>">
      <span class="escena" aria-hidden="true"><?= escena($p['clave']) ?></span>
      <span class="datos"><b><?= h($p['siglas']) ?></b><?php if ($p['nombre'] !== ''): ?><strong><?= h($p['nombre']) ?></strong><?php endif; ?><?php if ($p['lugar'] !== ''): ?><small><?= h($p['lugar']) ?></small><?php endif; ?></span>
      <span class="ir" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
    </a></li>
<?php endforeach; ?>
  </ul>
  <p class="nota">Cada planta pide su usuario y su contraseña. Si tu cuenta ve varias, entras una vez y te sirve en todas.</p>
</main>
<footer class="pie">AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.</footer>
<script src="js/plantas-mapa.js"></script>
<?php /* A la cuenta que tiene marcadas plantas que aún no operan (y sólo a ella, con su sesión abierta) se le dice cuáles son: lo contesta el servidor.
         A todos los demás las doce les salen iguales. Estas letras no llegan al navegador. */ ?>
<script>
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('ca_sesion') || 'null'); if (!s || !s.token) return;
    fetch('plantas.php', { method: 'POST', headers: { Authorization: 'Bearer ' + s.token } }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.faltan || !r.faltan.length) return;
      Array.prototype.forEach.call(document.querySelectorAll('.planta'), function (a) {
        var falta = r.faltan.indexOf(a.getAttribute('data-clave')) >= 0, e = document.createElement('span');
        a.classList.add(falta ? 'falta' : 'viva'); e.className = 'rotulo'; e.appendChild(document.createElement('i')); e.appendChild(document.createTextNode(falta ? r.no : r.si)); a.appendChild(e);
      });
      if (window.CA_MAPA) CA_MAPA(r.faltan);
    }).catch(function () {});
  } catch (e) {}
})();
</script>
</body>
</html>
