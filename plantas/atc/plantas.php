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
   · LA QUE TODAVÍA NO SE INSTALA (?planta=atv): «Que cuando alguien ingrese lo mande al inicio de sesión nada más, aunque no haya usuarios
     registrados ni nada». Se ve su inicio de sesión; al querer entrar dice que esa planta aún no tiene cuentas. Lo que se escribe NO se
     manda a ningún lado (los campos no llevan name y no hay petición). El día que se instale, la misma liga lleva a su inicio de sesión.
   · CADA QUIEN A SU PLANTA (pedido del usuario: «Ellos no tienen por qué seleccionar una»): si en este navegador hay una sesión abierta
     de alguien que sólo ve una planta —el guardia, el médico—, pasa directo a la suya. El menú es para quien ve varias (Administración,
     el cliente) y para quien todavía no entra. Quién entra lo decide cada planta, con su usuario y su contraseña.
   ═══════════════════════════════════════════════════════════ */
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, must-revalidate');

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

/** El inicio de sesión de una planta que todavía no se instala (con el aspecto de login.html). No manda nada: sólo dice que no tiene cuentas. */
function entrada(array $p): void
{
    ?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Iniciar sesión · Planta <?= h($p['siglas']) ?> · Control de Accesos · AVBA</title>
<link rel="icon" href="assets/logos/avba.png">
<meta name="theme-color" content="#0B2545">
<link rel="stylesheet" href="css/ca.css">
<style>.planta-nombre{display:inline-block;vertical-align:middle;font-size:.56em;font-weight:800;letter-spacing:.02em;line-height:1.2;padding:3px 10px;margin-left:6px;border-radius:999px;background:#fff3cd;color:#6b4e00;border:1px solid #e6c65c}</style>
</head>
<body>
<header class="cab">
  <img src="assets/logos/avba.png" alt="AVBA">
  <h1>Control de Accesos <span class="planta-nombre">Planta <?= h($p['siglas']) ?></span></h1>
  <p><?= h($p['nombre'] . ' · ' . $p['lugar']) ?></p>
</header>
<main>
  <form class="card" id="f-login">
    <h2>Iniciar sesión</h2>
    <p style="margin-bottom:14px">Con tu cuenta de Control de Accesos de esta planta.</p>
    <div class="aviso info" id="aviso" hidden role="alert">La planta <?= h($p['siglas']) ?> todavía no tiene cuentas registradas. Cuando esté lista, aquí vas a entrar con tu usuario y tu contraseña.</div>
    <div class="campo"><label for="usuario">Usuario</label>
      <input id="usuario" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="50"></div>
    <div class="campo"><label for="password">Contraseña</label>
      <input id="password" type="password" autocomplete="off" required></div>
    <button class="btn ancho" id="b-login" type="submit">Entrar</button>
  </form>
  <p style="text-align:center;font-size:14px;margin-top:6px"><a href="plantas.php" style="color:var(--sub);display:inline-block;padding:12px">← Elegir otra planta</a></p>
</main>
<script>
document.getElementById('f-login').addEventListener('submit', function (e) {
  e.preventDefault(); document.getElementById('password').value = ''; document.getElementById('aviso').hidden = false;
});
</script>
</body>
</html>
<?php
}

$plantas = plantas(dirname(__DIR__));

// ── El inicio de sesión de una planta: el suyo si ya está instalada; si no, el de aquí ──
if (isset($_GET['planta'])) {
    $una = array_values(array_filter($plantas, fn($p) => $p['clave'] === $_GET['planta']))[0] ?? null;
    if (!$una || $una['carpeta'] !== '') { header('Location: ' . ($una ? '../' . $una['carpeta'] . '/login.html' : 'plantas.php'), true, 302); exit; }
    entrada($una); exit;
}
?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="assets/logos/avba.png">
<title>Control de Accesos — elige la planta</title>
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
<style>
:root{
  --azul:#185FA5; --azul-dark:#0C447C; --azul-light:#E6F1FB; --oro:#C49A28;
  --texto:#1a1a2e; --texto-sub:#5a6072; --borde:#dfe5ef; --gris-bg:#f0f4f9;
}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:var(--gris-bg);color:var(--texto);min-height:100vh;display:flex;flex-direction:column}
.hero{
  background:radial-gradient(1100px 380px at 15% -10%, rgba(24,95,165,.55), transparent 60%),
             radial-gradient(900px 340px at 90% 0%, rgba(196,154,40,.20), transparent 55%),
             linear-gradient(160deg,#0B2545 0%,#0C447C 100%);
  color:#fff;padding:18px 18px 66px;text-align:center;
}
.regresa{display:inline-flex;align-items:center;min-height:44px;color:#fff;font-size:14px;font-weight:600;text-decoration:none;padding:0 6px;border-radius:8px}
.regresa:hover{text-decoration:underline}
.regresa:focus-visible{outline:3px solid #F2D68A;outline-offset:2px}
.barra{max-width:1080px;margin:0 auto;text-align:left}
.marca{display:inline-block;margin:6px auto 16px;padding:12px 24px;border-radius:18px;background:#fff;box-shadow:0 14px 38px rgba(0,0,0,.32)}
.marca img{display:block;width:140px;max-width:46vw;height:auto}
.hero h1{font-size:27px;line-height:1.2}
.hero p{font-size:15.5px;color:rgba(255,255,255,.85);margin-top:6px}
.wrap{max-width:1080px;margin:-36px auto 0;padding:0 18px 40px;width:100%;flex:1}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:16px;list-style:none}
.planta{
  display:flex;align-items:center;gap:14px;width:100%;min-height:104px;text-decoration:none;color:inherit;background:#fff;
  border:1px solid rgba(0,0,0,.06);border-left:5px solid var(--azul);border-radius:16px;padding:16px 18px;
  box-shadow:0 3px 14px rgba(12,68,124,.09);transition:box-shadow .18s ease,border-color .18s ease;
}
.planta:hover{box-shadow:0 14px 34px rgba(12,68,124,.18);border-left-color:var(--oro)}
.planta:focus-visible{outline:3px solid var(--azul);outline-offset:3px}
.ico{width:50px;height:50px;border-radius:14px;flex:none;background:var(--azul-light);color:var(--azul-dark);display:flex;align-items:center;justify-content:center}
.ico svg{width:27px;height:27px}
.planta b{display:block;font-size:21px;line-height:1.2;overflow-wrap:anywhere}
.planta strong{display:block;font-size:15px;line-height:1.3;margin-top:3px}
.planta small{display:block;font-size:13px;line-height:1.35;color:var(--texto-sub);margin-top:1px}
.grid li{display:flex}
.ir{margin-left:auto;font-size:20px;font-weight:700;color:var(--azul);white-space:nowrap}
.nota{margin-top:22px;font-size:13.5px;color:var(--texto-sub);text-align:center;line-height:1.5}
.pie{text-align:center;padding:20px 18px 26px;font-size:12px;color:var(--texto-sub);border-top:1px solid var(--borde);background:#fff}
@media(max-width:560px){.grid{grid-template-columns:1fr}.hero h1{font-size:24px}.grid{gap:12px}.planta{min-height:88px;padding:13px 18px}}
@media(max-width:400px){.planta{gap:12px;padding:13px 14px}.ico{width:44px;height:44px}}   /* en un teléfono angosto, que el nombre quepa en un renglón */
</style>
</head>
<body>
<header class="hero">
  <div class="barra"><a class="regresa" href="../">← Todas las plataformas</a></div>
  <div class="marca"><img src="assets/logos/avba.png" alt="AVBA"></div>
  <h1>Control de Accesos</h1>
  <p>¿A qué planta quieres entrar?</p>
</header>
<main class="wrap">
  <ul class="grid">
<?php foreach ($plantas as $p): ?>
    <li><a class="planta" href="<?= h($p['carpeta'] !== '' ? '../' . $p['carpeta'] . '/index.html?planta=' . $p['clave'] : 'plantas.php?planta=' . $p['clave']) ?>" data-clave="<?= h($p['clave']) ?>">
      <span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V9l6 4V9l6 4V4h5v17z"/><path d="M7.5 17h1M12 17h1M16.5 17h1"/></svg></span>
      <span><b><?= h($p['siglas']) ?></b><?php if ($p['nombre'] !== ''): ?><strong><?= h($p['nombre']) ?></strong><?php endif; ?><?php if ($p['lugar'] !== ''): ?><small><?= h($p['lugar']) ?></small><?php endif; ?></span>
      <span class="ir" aria-hidden="true">→</span>
    </a></li>
<?php endforeach; ?>
  </ul>
  <p class="nota">Cada planta pide su usuario y su contraseña. Si tu cuenta ve varias, entras una vez y te sirve en todas.</p>
</main>
<footer class="pie">AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.</footer>
</body>
</html>
