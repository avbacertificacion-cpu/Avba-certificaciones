/* ══════════════════════════════════════════════════════════════
   EL ÁREA DE PRUEBAS, en cada página (cuidado 63; api/AreaPruebas.php)

   Sólo corre en el área: al armarla se pega al final de SU js/planta.js (AreaPruebas::copiar). En la planta de verdad ninguna página lo carga.
     · la franja de arriba: que esto es una prueba, con qué papel se está viendo y cambiar de papel con un toque;
     · «¿Sin documento a la mano?»: los documentos de ejemplo en la ventana de subir (el evento «ca-subir» de js/documental.js);
     · sin el enlace, ninguna página se abre: manda a area.html.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (!window.CA_PLANTA || CA_PLANTA.clave !== 'laguna') return;
  var PAPELES = [['empresa', 'La empresa'], ['avba', 'AVBA revisa'], ['planta', 'La planta'], ['caseta', 'La caseta']];
  var pagina = (location.pathname.split('/').pop() || 'index.html').toLowerCase(), LLAVE = '', PAPEL = '';
  function leer(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  LLAVE = leer('ca_area');
  if (pagina !== 'area.html' && !LLAVE) { location.replace('area.html'); return; }
  try { PAPEL = (JSON.parse(leer('ca_sesion') || 'null') || {}).papel || ''; } catch (e) {}

  function pedir(accion, mas) {
    var b = Object.assign({ accion: accion, llave: LLAVE }, mas || {});
    return fetch('area.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      .then(function (r) { return r.json(); }, function () { throw new Error('No se pudo conectar: revisa tu internet.'); });
  }
  /** Entra con un papel: guarda su sesión como lo hace el inicio de sesión y abre su página */
  function entrar(papel) {
    return pedir('ENTRAR', { papel: papel }).then(function (r) {
      if (r.status !== 'success') throw new Error(r.message || 'No se pudo entrar.');
      var o = { turno: '', modo: '', llave_envio: '', base_local: false, plantas: [] };
      Object.keys(r).forEach(function (k) { if (k !== 'status' && k !== 'message' && r[k] !== null) o[k] = r[k]; });
      localStorage.setItem('ca_sesion', JSON.stringify(o)); localStorage.setItem('ca_ya_entro', '1');
      try { sessionStorage.removeItem('ca_doc_tab'); } catch (e) {}
      location.href = r.ir;
    });
  }
  window.CA_AREA = { pedir: pedir, entrar: entrar, PAPELES: PAPELES, llave: function (v) { if (v !== undefined) { LLAVE = v; try { if (v) localStorage.setItem('ca_area', v); else localStorage.removeItem('ca_area'); } catch (e) {} } return LLAVE; } };
  if (pagina === 'area.html') return;

  /* ── La franja ── */
  var CSS = '#area-tira{position:relative;z-index:60;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:8px max(16px,env(safe-area-inset-right)) 8px max(16px,env(safe-area-inset-left));background:#ffcf5c;color:#2a1a00;font:600 14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '#area-tira b{font-weight:800}#area-tira .ap{display:flex;gap:4px;flex-wrap:wrap}#area-tira button,#area-tira a{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 13px;border-radius:999px;font:700 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#2a1a00;background:rgba(255,255,255,.55);white-space:nowrap}' +
    '#area-tira button:hover,#area-tira a:hover{background:#fff}#area-tira button:focus-visible,#area-tira a:focus-visible{outline:3px solid #2a1a00;outline-offset:1px}#area-tira button[aria-pressed=true]{background:#2a1a00;color:#ffdf9a}#area-tira .fin{margin-left:auto}#area-tira [disabled]{opacity:.55;cursor:default}' +
    '@media(max-width:700px){#area-tira{padding:7px 10px;gap:6px}#area-tira .q{flex:1}#area-tira .ap{order:3;width:100%;display:grid;grid-template-columns:repeat(4,1fr)}#area-tira .ap button{padding:0 4px;font-size:12.5px;min-height:40px}#area-tira .fin{margin-left:0}}@media print{#area-tira,#area-ej{display:none!important}}' +
    '#otra-elegir,.plantas-sel,#m-maqueta{display:none!important}' +
    '#area-ej{border:2px dashed #ffcf5c;border-radius:14px;padding:12px;margin:0 0 14px;background:rgba(255,207,92,.1);font-size:14px}#area-ej b{display:block;margin-bottom:8px}#area-ej div{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '#area-ej button{min-height:44px;border-radius:11px;border:1px solid rgba(255,207,92,.7);background:rgba(255,207,92,.16);color:inherit;font:700 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;padding:6px 8px}#area-ej button:hover{background:rgba(255,207,92,.32)}#area-ej button:focus-visible{outline:3px solid #ffcf5c;outline-offset:1px}#area-ej button[aria-pressed=true]{background:#ffcf5c;color:#2a1a00}#area-ej button[disabled]{opacity:.55;cursor:default}#area-ej p{margin:10px 0 0;font-size:14px;line-height:1.45}#area-ej p:empty{display:none}';
  function franja() {
    if (document.getElementById('area-tira')) return;
    var s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
    var d = document.createElement('div'); d.id = 'area-tira'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Área de pruebas');
    d.innerHTML = '<span class="q"><b>Área de pruebas</b> · todo es inventado</span><span class="ap" role="group" aria-label="Ver como">' +
      PAPELES.map(function (p) { return '<button type="button" data-papel="' + p[0] + '" aria-pressed="' + (p[0] === PAPEL) + '">' + p[1] + '</button>'; }).join('') + '</span><a class="fin" href="area.html">Ver la guía</a>';
    document.body.insertBefore(d, document.body.firstChild);
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-papel]'); if (!b) return;
      var todos = [].slice.call(d.querySelectorAll('button')), q = d.querySelector('.q');
      todos.forEach(function (x) { x.disabled = true; }); q.textContent = 'Cambiando…';
      entrar(b.getAttribute('data-papel')).catch(function (e) { todos.forEach(function (x) { x.disabled = false; }); q.textContent = e.message; });
    });
  }

  /* ── Los documentos de ejemplo en la ventana de subir ── */
  var PIDE = 0;
  function ejemplos(ev) {
    var f = document.getElementById('dsub-f'), req = ev.detail.req, per = ev.detail.persona; if (!f) return;
    var c = document.getElementById('area-ej');
    if (!c) { c = document.createElement('div'); c.id = 'area-ej'; f.insertBefore(c, f.firstChild); c.addEventListener('click', usar); }
    c.CA = { tipo_id: req.tipo_id, persona_id: per ? per.id : 0, vigencia: req.vigencia };
    var l = [['bien', 'Correcto'], ['vencido', 'Vencido'], ['otra', per ? 'De otra persona' : 'De otra empresa'], ['falta', 'Falta una persona'], ['borroso', 'Foto borrosa']]
      .filter(function (x) { return (x[0] !== 'vencido' || req.vigencia !== 'N') && (x[0] !== 'falta' || req.lista === 'S'); });
    c.innerHTML = '<b>¿Sin documento a la mano? Usa uno de ejemplo:</b><div>' + l.map(function (x) { return '<button type="button" data-caso="' + x[0] + '" aria-pressed="false">' + x[1] + '</button>'; }).join('') + '</div><p role="status"></p>';
    PIDE++;
  }
  function usar(ev) {
    var b = ev.target.closest('[data-caso]'); if (!b) return;
    var c = document.getElementById('area-ej'), D = c.CA, bs = [].slice.call(c.querySelectorAll('button')), p = c.querySelector('p'), n = ++PIDE;
    bs.forEach(function (x) { x.disabled = true; x.setAttribute('aria-pressed', String(x === b)); }); p.textContent = 'Preparando el documento…';
    pedir('EJEMPLO', { tipo_id: D.tipo_id, persona_id: D.persona_id, caso: b.getAttribute('data-caso') }).then(function (r) {
      if (n !== PIDE) return;                                              // ya se abrió otra ventana
      if (r.status !== 'success') throw new Error(r.message || 'No se pudo preparar.');
      // Se quitan las hojas que hubiera y entra ésta como si se hubiera elegido del teléfono
      for (var x; (x = document.querySelector('#dsub-hojas [data-qh]'));) x.click();
      var dt = new DataTransfer();
      r.hojas.forEach(function (h) { var t = atob(h.jpg), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); dt.items.add(new File([a], h.nombre, { type: 'image/jpeg' })); });
      var inp = document.getElementById('dsub-a'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
      [['dsub-fecha', r.fecha], ['dsub-vence', r.vence]].forEach(function (y) { var i = document.getElementById(y[0]); i.value = y[1] || ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
      p.textContent = r.texto; bs.forEach(function (y) { y.disabled = false; });
    }).catch(function (e) { if (n !== PIDE) return; bs.forEach(function (y) { y.disabled = false; y.setAttribute('aria-pressed', 'false'); }); p.textContent = e.message || 'No se pudo preparar.'; });
  }
  document.addEventListener('ca-subir', ejemplos);
  if (document.body) franja(); else document.addEventListener('DOMContentLoaded', franja);
})();
