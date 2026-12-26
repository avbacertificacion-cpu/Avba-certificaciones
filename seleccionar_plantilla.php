<?php
/**
 * seleccionar_plantilla.php
 * Selector visual de plantillas de certificado para Calidad.
 *
 * Modos de uso:
 *   1. Standalone con ?redirect=: se elige una plantilla y al confirmar va a
 *      esa página con ?plantilla=tipo (sólo una página del propio sitio).
 *   2. Modal (?modal=1, el diálogo «Formatos de certificado (vista previa)» de
 *      calidad.html) o sin destino: sólo vista previa de los formatos, sin
 *      botones de elegir ni barra de confirmar. Antes mostraban «Usar esta
 *      plantilla» y «Confirmar selección», que aparentaban guardar una
 *      elección que nunca llegaba al certificado.
 *
 * GET  ?tipo=equipos   → preselecciona un tipo
 * GET  ?redirect=url   → tras confirmar va a url?plantilla=tipo. Sólo se acepta
 *                        una ruta relativa a una página del propio sitio
 *                        (calidad.html, /calidad.html?pestana=tipos); lo demás
 *                        —javascript:, otro dominio, //dominio, ..— se ignora.
 * POST ?accion=guardar → valida el tipo y devuelve JSON {ok, tipo, titulo}
 *
 * La elección NO se guarda en ningún lado. Antes se escribía en $_SESSION,
 * pero nada la leía: cada certificado sale con la plantilla de su tipo
 * (Certificaciones::renderCertTemplate recibe plantilla_tipo de quien lo
 * genera). Se quitó para no aparentar una configuración que no existe; la
 * respuesta sigue igual para quien la pida.
 *
 * Las vistas previas (api/preview_plantilla.php) piden sesión de personal:
 * llevan la firma del director y el sello. Un <iframe> no puede mandar la
 * cabecera X-Token, así que esta página pide un ticket de descarga
 * (TICKET_DESCARGA) con la sesión guardada y se lo pasa en la URL; el token
 * nunca va en la URL.
 */

ini_set('display_errors', 0);
ini_set('log_errors', 1);
error_reporting(E_ALL);

register_shutdown_function(function() {
    $e = error_get_last();
    if ($e && in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        // El detalle (mensaje, archivo y línea) ya va al log de PHP; en la
        // página no se muestran rutas del servidor.
        if (!headers_sent()) { http_response_code(500); header('Content-Type: text/html; charset=utf-8'); }
        echo '<pre style="padding:20px;color:red;font-family:monospace">No se pudo mostrar el selector de plantillas.</pre>';
    }
});

/** Texto seguro para HTML, también dentro de atributos. */
function e($s): string {
    return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
}

/**
 * Destino válido para ?redirect=, o '' si no lo es.
 *
 * Antes sólo pasaba por FILTER_SANITIZE_URL, que deja intacto 'javascript:':
 * un enlace a esta página con redirect=javascript:… ejecutaba código en el
 * dominio de la app al pulsar «Confirmar» y podía leer la sesión guardada.
 * Ahora sólo vale una página del propio sitio escrita como ruta relativa:
 * letras, números, guiones y subcarpetas, terminada en .html o .php, con una
 * consulta sencilla opcional. Sin esquema, sin dominio, sin '//', sin '..',
 * sin barras invertidas.
 */
function destinoSeguro($r): string {
    $r = is_string($r) ? trim($r) : '';
    if ($r === '' || strlen($r) > 300) return '';
    $ok = preg_match('#^/?(?:[A-Za-z0-9_\-]+/)*[A-Za-z0-9_\-]+\.(?:html|php)(?:\?[A-Za-z0-9_\-.=&%]*)?$#', $r);
    return $ok ? $r : '';
}

// ── Confirmar selección vía POST (AJAX) ──────────────────────────
// La llama esta misma página al confirmar con destino; sólo se valida el tipo
// (no se guarda nada). Se conserva la respuesta por si otro la consulta.
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['accion'] ?? '') === 'guardar') {
    $plantillas = require __DIR__ . '/config/plantillas.php';
    $tipo = preg_replace('/[^a-z0-9_]/', '', is_string($_POST['tipo'] ?? null) ? $_POST['tipo'] : '');
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    if (!isset($plantillas[$tipo])) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Tipo inválido']);
        exit;
    }
    echo json_encode(['ok' => true, 'tipo' => $tipo, 'titulo' => $plantillas[$tipo]['titulo']], JSON_UNESCAPED_UNICODE);
    exit;
}

$plantillas   = require __DIR__ . '/config/plantillas.php';
$tipoActual   = 'equipos';
$redirect     = destinoSeguro($_GET['redirect'] ?? '');
$modoModal    = isset($_GET['modal']);           // cuando se abre desde un iframe
// Elegir sólo tiene sentido si hay a dónde seguir: la elección no se guarda en
// ningún lado (ver arriba). En el modal y sin destino, sólo vista previa.
$conEleccion  = !$modoModal && $redirect !== '';
$tipoGet      = preg_replace('/[^a-z0-9_]/', '', is_string($_GET['tipo'] ?? null) ? $_GET['tipo'] : $tipoActual);
if (isset($plantillas[$tipoGet])) $tipoActual = $tipoGet;
if (!isset($plantillas[$tipoActual])) $tipoActual = (string)array_key_first($plantillas);
?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= $conEleccion ? 'Seleccionar Plantilla' : 'Formatos de certificado' ?> — AVBA</title>
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: 'Segoe UI', Arial, sans-serif;
  background: <?= $modoModal ? 'transparent' : '#f0f4f8' ?>;
  min-height: 100vh;
  padding: <?= $modoModal ? '0' : '32px 16px 48px' ?>;
  color: #1e293b;
}

/* ── Header ── */
.page-header {
  max-width: 1100px;
  margin: 0 auto 28px;
  display: flex;
  align-items: center;
  gap: 14px;
}
.page-header .logo { height: 38px; }
.page-title { font-size: 18px; font-weight: 700; color: #0B2545; }
.page-sub   { font-size: 12px; color: #64748b; margin-top: 2px; }

/* ── Cards grid ── */
.grid {
  max-width: 1100px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 24px;
}

.card {
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 2px 16px rgba(11,37,69,.09);
  border: 2.5px solid transparent;
  overflow: hidden;
  cursor: pointer;
  transition: border-color .18s, box-shadow .18s, transform .15s;
  display: flex;
  flex-direction: column;
}
.card:hover { box-shadow: 0 6px 28px rgba(11,37,69,.15); transform: translateY(-2px); }
.card.selected {
  border-color: #2060a8;
  box-shadow: 0 0 0 4px rgba(32,96,168,.15), 0 6px 28px rgba(11,37,69,.12);
}

/* ── Iframe preview ── */
.preview-area {
  position: relative;
  width: 100%;
  height: 340px;
  overflow: hidden;
  background: #e8edf3;
  cursor: pointer;
}
/* The cert is 215mm×279mm ≈ 812px×1054px at 96dpi.
   We want to fit 812px into the card width (~300px) → scale ≈ 0.37 */
.preview-area iframe {
  width: 812px;
  height: 1054px;
  border: none;
  transform: scale(0.37);
  transform-origin: 0 0;
  pointer-events: none;
  background: #fff;
}
.preview-overlay {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
}
.preview-spinner {
  width: 36px; height: 36px;
  border: 3px solid #c7d8ea;
  border-top-color: #2060a8;
  border-radius: 50%;
  animation: spin .7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.preview-area iframe.loaded + .preview-overlay { display: none; }
/* Sin sesión no hay vista previa: el aviso ocupa el lugar del indicador */
.preview-overlay.preview-aviso { padding: 0 24px; text-align: center; font-size: 12px; line-height: 1.5; color: #64748b; }

/* ── Card body ── */
.card-body { padding: 18px 20px 20px; flex: 1; display: flex; flex-direction: column; }
.card-badge {
  display: inline-block;
  font-size: 10px; font-weight: 700; letter-spacing: .6px;
  text-transform: uppercase; padding: 3px 8px; border-radius: 20px;
  margin-bottom: 10px;
}
.card-titulo { font-size: 15px; font-weight: 700; color: #0B2545; margin-bottom: 5px; }
.card-desc   { font-size: 12px; color: #64748b; line-height: 1.5; flex: 1; }
.card-campos {
  margin-top: 10px;
  font-size: 10.5px; color: #94a3b8; line-height: 1.6;
}
.card-campos strong { color: #475569; }

/* ── Select button ── */
.btn-select {
  margin-top: 14px;
  display: block; width: 100%;
  padding: 11px 16px;
  border-radius: 8px; border: none; cursor: pointer;
  font-size: 13px; font-weight: 700; letter-spacing: .2px;
  transition: opacity .15s, background .15s;
}
.btn-select:hover { opacity: .88; }

.card.selected .btn-select {
  background: #2060a8; color: #fff;
}
.card:not(.selected) .btn-select {
  background: #f1f5f9; color: #0B2545;
  border: 1.5px solid #cbd5e1;
}

/* ── Checkmark ── */
.check-badge {
  position: absolute; top: 10px; right: 10px;
  width: 28px; height: 28px; border-radius: 50%;
  background: #2060a8; color: #fff;
  display: none; align-items: center; justify-content: center;
  font-size: 14px; font-weight: 900;
  box-shadow: 0 2px 8px rgba(32,96,168,.4);
  z-index: 10;
}
.card.selected .check-badge { display: flex; }

/* ── Bottom bar ── */
.bottom-bar {
  position: <?= $modoModal ? 'sticky' : 'fixed' ?>;
  bottom: 0; left: 0; right: 0;
  background: #fff;
  border-top: 1px solid #e2e8f0;
  padding: 14px 24px;
  display: flex; align-items: center; justify-content: space-between;
  gap: 16px;
  z-index: 100;
  box-shadow: 0 -2px 16px rgba(11,37,69,.07);
}
.selected-label { font-size: 13px; color: #64748b; }
.selected-label strong { color: #0B2545; font-size: 14px; }
.btn-confirmar {
  padding: 11px 28px; border-radius: 8px; border: none; cursor: pointer;
  background: #0B2545; color: #fff;
  font-size: 13px; font-weight: 700; letter-spacing: .3px;
  transition: opacity .15s;
}
.btn-confirmar:hover { opacity: .87; }
.btn-confirmar:disabled { opacity: .4; cursor: default; }

/* ── Sólo vista previa (modal y sin destino): nada que elegir ── */
.solo-vista .card, .solo-vista .preview-area { cursor: default; }
.solo-vista .grid { padding-bottom: 24px; }
</style>
</head>
<body<?= $conEleccion ? '' : ' class="solo-vista"' ?>>

<?php if (!$modoModal): ?>
<div class="page-header">
  <img src="assets/logos/avba.png" alt="AVBA" class="logo">
  <div>
<?php if ($conEleccion): ?>
    <div class="page-title">Seleccionar Plantilla de Certificado</div>
    <div class="page-sub">Elige la plantilla adecuada — la vista previa muestra el certificado real con datos de ejemplo</div>
<?php else: ?>
    <div class="page-title">Formatos de certificado</div>
    <div class="page-sub">Vista previa con datos de ejemplo — cada certificado sale con el formato de su módulo</div>
<?php endif; ?>
  </div>
</div>
<?php endif; ?>

<div class="grid" id="grid">
<?php
$colores = ['equipos'=>'#0B2545','accesorios'=>'#1a5580','personal'=>'#2d6a4f'];
$labels  = [
  'equipos'    => 'Maquinaria',
  'accesorios' => 'Accesorios',
  'personal'   => 'Capacitación',
];
foreach ($plantillas as $tipo => $p):
  $tipo    = (string)$tipo;
  $esSel   = $conEleccion && ($tipo === $tipoActual);
  $color   = $colores[$tipo] ?? '#0B2545';
  // El color va dentro de un atributo style: sólo un hexadecimal de 6 dígitos.
  if (!preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) $color = '#0B2545';
  $label   = $labels[$tipo] ?? $tipo;
  $modulos = is_array($p['modulos'] ?? null) ? $p['modulos'] : [];
?>
<div class="card<?= $esSel ? ' selected' : '' ?>" data-tipo="<?= e($tipo) ?>">

  <div class="preview-area">
<?php if ($conEleccion): ?>
    <div class="check-badge">✓</div>
<?php endif; ?>
    <?php /* Sin src: el script lo pone con un ticket de descarga (la vista
             previa pide sesión de personal y un iframe no manda cabeceras). */ ?>
    <iframe data-tipo="<?= e($tipo) ?>" loading="lazy" title="<?= e('Vista previa: ' . ($p['titulo'] ?? $tipo)) ?>"></iframe>
    <div class="preview-overlay"><div class="preview-spinner"></div></div>
  </div>

  <div class="card-body">
    <span class="card-badge" style="background:<?= $color ?>22;color:<?= $color ?>"><?= e($label) ?></span>
    <div class="card-titulo"><?= e($p['titulo'] ?? '') ?></div>
    <div class="card-desc"><?= e($p['detalle'] ?? '') ?></div>
    <div class="card-campos">
      <strong>Módulos:</strong> <?= e(implode(', ', array_map('strval', $modulos))) ?>
    </div>
<?php if ($conEleccion): ?>
    <button type="button" class="btn-select" data-tipo="<?= e($tipo) ?>">
      <?= $esSel ? '✓ Seleccionada' : 'Usar esta plantilla' ?>
    </button>
<?php endif; ?>
  </div>

</div>
<?php endforeach; ?>
</div><!-- /.grid -->

<?php if ($conEleccion): ?>
<div class="bottom-bar">
  <div class="selected-label">
    Plantilla seleccionada: <strong id="lbl-selected"><?= e($plantillas[$tipoActual]['titulo'] ?? $tipoActual) ?></strong>
  </div>
  <button type="button" class="btn-confirmar" id="btn-confirmar">
    Confirmar selección
  </button>
</div>
<?php endif; ?>

<?php
// Valores de PHP para el script: json_encode con JSON_HEX_* no deja salir
// '<', '>', '&' ni comillas, así que nada puede cerrar el <script>.
$jsFlags = JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;
?>
<script>
(function () {
  'use strict';

  const plantillas = <?= json_encode(array_map(fn($t, $p) => ['tipo' => (string)$t, 'titulo' => (string)($p['titulo'] ?? $t)], array_keys($plantillas), $plantillas), $jsFlags) ?>;
  let tipoSeleccionado = <?= json_encode($tipoActual, $jsFlags) ?>;
  // false en el modal y sin destino: sólo vista previa (no hay botones).
  const CON_ELECCION = <?= $conEleccion ? 'true' : 'false' ?>;
  // Ya validado en el servidor (destinoSeguro): una página del propio sitio, o ''.
  const DESTINO = <?= json_encode($redirect, $jsFlags) ?>;

  function seleccionar(tipo) {
    if (!plantillas.some(p => p.tipo === tipo)) return;
    tipoSeleccionado = tipo;

    // Update card states
    document.querySelectorAll('.card').forEach(c => {
      const esSel = c.dataset.tipo === tipo;
      c.classList.toggle('selected', esSel);
      const btn = c.querySelector('.btn-select');
      if (btn) btn.textContent = esSel ? '✓ Seleccionada' : 'Usar esta plantilla';
    });

    // Update bottom bar
    const info = plantillas.find(p => p.tipo === tipo);
    document.getElementById('lbl-selected').textContent = info ? info.titulo : tipo;
  }

  // Sólo existe con destino: no guarda nada, valida el tipo y lo pasa a la
  // página destino como ?plantilla=.
  function confirmar() {
    const btn = document.getElementById('btn-confirmar');
    if (!btn || !DESTINO) return;
    btn.disabled = true;
    btn.textContent = 'Abriendo…';

    fetch('seleccionar_plantilla.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'accion=guardar&tipo=' + encodeURIComponent(tipoSeleccionado)
    })
    .then(r => r.json())
    .then(data => {
      if (!data.ok) { alert('Error: ' + (data.error || 'intenta de nuevo.')); btn.disabled = false; btn.textContent = 'Confirmar selección'; return; }
      window.location.href = DESTINO + (DESTINO.includes('?') ? '&' : '?') + 'plantilla=' + encodeURIComponent(tipoSeleccionado);
    })
    .catch(() => { btn.disabled = false; btn.textContent = 'Confirmar selección'; alert('Error de red'); });
  }

  /* ── Vistas previas ──
     api/preview_plantilla.php pide sesión de personal: el certificado de
     muestra lleva la firma del director y el sello. Se pide un ticket de
     descarga con la sesión guardada (el token va en la cabecera, nunca en la
     URL) y se pone en el src de cada iframe. Sin sesión, se avisa. */
  function tokenSesion() {
    try { return (JSON.parse(localStorage.getItem('avba_session') || '{}') || {}).token || ''; }
    catch (_) { return ''; }
  }

  function pedirTicket() {
    const tok = tokenSesion();
    if (!tok) return Promise.resolve('');
    return fetch('api/index.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': tok },
      body: JSON.stringify({ action: 'TICKET_DESCARGA', token: tok }),
      cache: 'no-store'
    })
    .then(r => (r.ok ? r.json() : null))
    .then(d => (d && d.status === 'success' && /^[a-f0-9]{64}$/.test(String(d.ticket || ''))) ? d.ticket : '')
    .catch(() => '');
  }

  function cargarVistasPrevias() {
    const marcos = document.querySelectorAll('.preview-area iframe[data-tipo]');
    marcos.forEach(ifr => {
      // El iframe vacío dispara 'load' con about:blank: sólo cuenta la vista real.
      ifr.addEventListener('load', () => { if (ifr.getAttribute('src')) ifr.classList.add('loaded'); });
    });
    pedirTicket().then(ticket => {
      marcos.forEach(ifr => {
        if (ticket) {
          ifr.src = 'api/preview_plantilla.php?tipo=' + encodeURIComponent(ifr.dataset.tipo || '')
                  + '&ticket=' + encodeURIComponent(ticket);
          return;
        }
        const capa = ifr.parentNode && ifr.parentNode.querySelector('.preview-overlay');
        if (capa) {
          capa.textContent = 'Inicia sesión en el sistema para ver la vista previa.';
          capa.classList.add('preview-aviso');
        }
      });
    });
  }

  // Clic en la tarjeta o en su botón: sin onclick en línea con datos. En sólo
  // vista previa no hay nada que elegir.
  if (CON_ELECCION) {
    document.querySelectorAll('.card[data-tipo]').forEach(card => {
      card.addEventListener('click', () => seleccionar(card.dataset.tipo || ''));
    });
    document.querySelectorAll('.btn-select[data-tipo]').forEach(btn => {
      btn.addEventListener('click', ev => { ev.stopPropagation(); seleccionar(btn.dataset.tipo || ''); });
    });
    const btnConfirmar = document.getElementById('btn-confirmar');
    if (btnConfirmar) btnConfirmar.addEventListener('click', confirmar);
  }

  cargarVistasPrevias();
})();
</script>

</body>
</html>
