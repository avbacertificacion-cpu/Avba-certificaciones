<?php
/* ═══════════════════════════════════════════════════════════
   CONTROL DE ACCESOS · ¿A QUÉ PLANTA?
   Es lo que abre la dirección corta, gestion.avba.com.mx/controlaccesos/ (.htaccess: DirectoryIndex).

   Pedido del usuario (24/12/2026): «Lo que no me gusta es que tengo que poner la URL completa de CDU, de Tamazunchale, de ATC, pero
   quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas» y «demás que vamos a ir
   agregando».

   Vive en la carpeta de ATC porque ésa es la dirección, pero no es parte de su programa: la entrada de ATC sigue siendo index.html, y
   las tabletas, las ligas entre páginas y los correos nunca usan la dirección corta (la app abre accesos.html).

   · LAS PLANTAS SALEN SOLAS: cada una es una carpeta del sitio (controlaccesos = ATC, controlaccesos-<clave> = las demás). Aquí aparece
     la que ya está instalada (tiene su config/config.php): al agregar una planta no se toca esta página. En grande, sus siglas y, debajo,
     dónde está: los de MENU (los dijo el usuario) o, en una planta nueva, los de sus reglas (api/plantas/<clave>.json: «nombre» y
     «nombreCompleto», que pone herramientas/planta-nueva.mjs). De config.php sólo se mira si existe, no se lee; y de cada
     planta no se enseña nada más que su nombre.
   · CADA QUIEN A SU PLANTA (pedido del usuario: «Ellos no tienen por qué seleccionar una»): si en este navegador hay una sesión abierta
     de alguien que sólo ve una planta —el guardia, el médico—, pasa directo a la suya. El menú es para quien ve varias (Administración,
     el cliente) y para quien todavía no entra. Quién entra lo decide cada planta, con su usuario y su contraseña.
   ═══════════════════════════════════════════════════════════ */
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, must-revalidate');

/** Cómo sale cada planta: [en grande, debajo]. «CDU está en Dulces Nombres. ATC está en Altamira, Tamaulipas. Y ATC es la 3 y 4» (24/12/2026). */
const MENU = ['atc' => ['ATC III y IV', 'Altamira, Tamaulipas'], 'cdu' => ['CDU', 'Dulces Nombres'], 'tmz' => ['TMZ', 'Tamazunchale']];

/** Las plantas instaladas, ATC primero: [clave, carpeta, siglas («TMZ»), lugar («Tamazunchale»; vacío si no se sabe)]. */
function plantas(string $sitio): array
{
    $l = [];
    foreach (glob($sitio . '/controlaccesos*', GLOB_ONLYDIR) ?: [] as $d) {
        $carpeta = basename($d);
        if (!preg_match('/^controlaccesos(?:-([a-z0-9]{1,20}))?$/', $carpeta, $m)) continue;
        if (!is_file($d . '/config/config.php') || !is_file($d . '/api/index.php')) continue;       // publicada, pero sin instalar
        $clave = $m[1] ?? 'atc';
        $r = $clave === 'atc' ? [] : json_decode((string)@file_get_contents($d . '/api/plantas/' . $clave . '.json'), true);
        $texto = fn($k) => is_array($r) && is_string($r[$k] ?? null) ? trim($r[$k]) : '';
        [$siglas, $lugar] = MENU[$clave] ?? [$texto('nombre') ?: strtoupper($clave), $texto('nombreCompleto')];
        $l[] = ['clave' => $clave, 'carpeta' => $carpeta, 'siglas' => $siglas, 'lugar' => $lugar === $siglas ? '' : $lugar];
    }
    usort($l, fn($a, $b) => [$a['carpeta'] !== 'controlaccesos', $a['carpeta']] <=> [$b['carpeta'] !== 'controlaccesos', $b['carpeta']]);
    return $l;
}
function h(string $t): string { return htmlspecialchars($t, ENT_QUOTES, 'UTF-8'); }

$plantas = plantas(dirname(__DIR__));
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
  var PLANTAS = <?= json_encode(array_column($plantas, 'carpeta', 'clave'), JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_FORCE_OBJECT) ?>;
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
  display:flex;align-items:center;gap:16px;min-height:116px;text-decoration:none;color:inherit;background:#fff;
  border:1px solid rgba(0,0,0,.06);border-left:5px solid var(--azul);border-radius:16px;padding:20px;
  box-shadow:0 3px 14px rgba(12,68,124,.09);transition:box-shadow .18s ease,border-color .18s ease;
}
.planta:hover{box-shadow:0 14px 34px rgba(12,68,124,.18);border-left-color:var(--oro)}
.planta:focus-visible{outline:3px solid var(--azul);outline-offset:3px}
.ico{width:50px;height:50px;border-radius:14px;flex:none;background:var(--azul-light);color:var(--azul-dark);display:flex;align-items:center;justify-content:center}
.ico svg{width:27px;height:27px}
.planta b{display:block;font-size:21px;line-height:1.2;overflow-wrap:anywhere}
.planta small{display:block;font-size:14px;overflow-wrap:anywhere;color:var(--texto-sub);margin-top:4px}
.ir i{font-style:normal}
.ir{margin-left:auto;font-size:14px;font-weight:700;color:var(--azul);white-space:nowrap}
.nota{margin-top:22px;font-size:13.5px;color:var(--texto-sub);text-align:center;line-height:1.5}
.vacio{background:#fff;border-radius:16px;padding:26px;text-align:center;color:var(--texto-sub)}
.pie{text-align:center;padding:20px 18px 26px;font-size:12px;color:var(--texto-sub);border-top:1px solid var(--borde);background:#fff}
@media(max-width:560px){.grid{grid-template-columns:1fr}.hero h1{font-size:24px}.planta{min-height:92px;padding:16px 18px}}
@media(max-width:400px){.ir i{display:none}.ir{font-size:20px}}   /* en un teléfono angosto, que el nombre quepa en un renglón */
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
<?php if ($plantas): ?>
  <ul class="grid">
<?php foreach ($plantas as $p): ?>
    <li><a class="planta" href="../<?= h($p['carpeta']) ?>/index.html" data-clave="<?= h($p['clave']) ?>">
      <span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V9l6 4V9l6 4V4h5v17z"/><path d="M7.5 17h1M12 17h1M16.5 17h1"/></svg></span>
      <span><b><?= h($p['siglas']) ?></b><?php if ($p['lugar'] !== ''): ?><small><?= h($p['lugar']) ?></small><?php endif; ?></span>
      <span class="ir"><i>Entrar </i>→</span>
    </a></li>
<?php endforeach; ?>
  </ul>
  <p class="nota">Cada planta pide su usuario y su contraseña. Si tu cuenta ve varias, entras una vez y te sirve en todas.</p>
<?php else: ?>
  <p class="vacio">No se encontró ninguna planta. Avísale a AVBA.</p>
<?php endif; ?>
</main>
<footer class="pie">AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.</footer>
</body>
</html>
