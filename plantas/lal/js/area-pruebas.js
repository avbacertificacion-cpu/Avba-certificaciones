/* ══════════════════════════════════════════════════════════════
   EL ÁREA DE PRUEBAS, en cada página (cuidado 63; api/AreaPruebas.php)

   Sólo corre en el área: al armarla se pega al final de SU js/planta.js (AreaPruebas::copiar). En la planta de verdad ninguna página lo carga.
     · la franja de arriba: que esto es una prueba, con qué papel se está viendo y cambiar de papel con un toque;
     · en la caseta, la cámara de prueba: el lector «ve» el QR de la persona que se toca, sin cámara ni papel (para enseñarlo en una computadora);
     · «¿Sin documento a la mano?»: los documentos de ejemplo en la ventana de subir (el evento «ca-subir» de js/documental.js);
     · la empresa con la que se está probando: la de ejemplo o la que creó quien prueba (CA_AREA.empresa);
     · sin el enlace o sin haber entrado con su usuario, ninguna página se abre: manda a area.html.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (!window.CA_PLANTA || CA_PLANTA.clave !== 'laguna') return;
  var PAPELES = [['empresa', 'La empresa', 'Empresa'], ['avba', 'AVBA revisa', 'AVBA'], ['medico', 'Servicio médico', 'Médico'], ['planta', 'La planta', 'Planta'], ['caseta', 'La caseta', 'Caseta']];      // [papel, nombre, nombre corto (teléfono)]
  var pagina = (location.pathname.split('/').pop() || 'index.html').toLowerCase(), LLAVE = '', PAPEL = '';
  function leer(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  LLAVE = leer('ca_area'); var EMP = +leer('ca_area_emp') || 0;
  function guarda(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
  // «Salir», o la sesión que venció: aquí se entra por la portada; el inicio de sesión de la planta no conoce los accesos del área
  if (pagina === 'login.html' || (pagina !== 'area.html' && !LLAVE)) { location.replace('area.html'); return; }
  try { PAPEL = (JSON.parse(leer('ca_sesion') || 'null') || {}).papel || ''; } catch (e) {}

  function pedir(accion, mas) {
    var b = Object.assign({ accion: accion, llave: LLAVE, empresa_id: EMP }, mas || {});
    return fetch('area.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      .then(function (r) { return r.json(); }, function () { throw new Error('No se pudo conectar: revisa tu internet.'); });
  }
  /** Entra con un papel: guarda su sesión como lo hace el inicio de sesión y abre su página */
  function entrar(papel) {
    return pedir('ENTRAR', { papel: papel }).then(function (r) {
      if (r.status !== 'success') throw new Error(r.message || 'No se pudo entrar.');
      if (r.empresa_id) { EMP = r.empresa_id; guarda('ca_area_emp', EMP); }
      var o = { turno: '', modo: '', llave_envio: '', base_local: false, plantas: [] };
      Object.keys(r).forEach(function (k) { if (k !== 'status' && k !== 'message' && r[k] !== null) o[k] = r[k]; });
      localStorage.setItem('ca_sesion', JSON.stringify(o)); localStorage.setItem('ca_ya_entro', '1');
      try { sessionStorage.removeItem('ca_doc_tab'); } catch (e) {}
      location.href = r.ir;
    });
  }
  window.CA_AREA = { pedir: pedir, entrar: entrar, PAPELES: PAPELES, llave: function (v) { if (v !== undefined) { LLAVE = v; guarda('ca_area', v); } return LLAVE; },
                     empresa: function (v) { if (v !== undefined) { EMP = +v || 0; guarda('ca_area_emp', EMP); } return EMP; } };
  if (pagina === 'area.html') return;

  /* ── La franja: debajo de las ventanas, que si no les tapa su barra con «Cerrar». La revisión de un documento, en computadora, empieza abajo de ella
     (--tira: su alto): se ven las dos y se cambia de papel sin cerrar. En el teléfono la revisión ocupa toda la pantalla ── */
  var CSS = '#area-tira{position:relative;z-index:25;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:8px max(16px,env(safe-area-inset-right)) 8px max(16px,env(safe-area-inset-left));background:#ffcf5c;color:#2a1a00;font:600 14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '#area-tira .c{display:none}#area-tira b{font-weight:800}#area-tira .ap{display:flex;gap:4px;flex-wrap:wrap}#area-tira button,#area-tira a{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 13px;border-radius:999px;font:700 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#2a1a00;background:rgba(255,255,255,.55);white-space:nowrap}' +
    '#area-tira button:hover,#area-tira a:hover{background:#fff}#area-tira button:focus-visible,#area-tira a:focus-visible{outline:3px solid #2a1a00;outline-offset:1px}#area-tira button[aria-pressed=true]{background:#2a1a00;color:#ffdf9a}#area-tira .fin{margin-left:auto}#area-tira [disabled]{opacity:.55;cursor:default}' +
    '@media(min-width:701px){body:has(#rev:not([hidden])) #area-tira{position:sticky;top:0}body:has(#area-tira) #rev{top:var(--tira,0px)}}' +
    '@media(max-width:700px){#area-tira{padding:7px 10px;gap:6px}#area-tira .q{flex:1}#area-tira .ap{order:3;width:100%;display:grid;grid-template-columns:repeat(5,auto)}#area-tira .l{display:none}#area-tira .c{display:inline}#area-tira .ap button{padding:0 4px;font-size:12.5px;min-height:40px}#area-tira .fin{margin-left:0}}@media print{#area-tira,#area-ej{display:none!important}}' +
    '#area-cam{border:2px dashed #d99a00;border-radius:14px;padding:12px 14px;margin:0 0 14px;background:#fff8e3;color:#2a1a00;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}#area-cam b,#area-cam span{display:block}#area-cam div,#area-cam-b div{display:flex;flex-wrap:wrap;gap:8px;margin-top:9px}' +
    '#area-cam button,#area-cam-b button{min-height:44px;padding:6px 14px;border-radius:11px;border:1px solid #d99a00;background:#ffcf5c;color:#2a1a00;font:700 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;text-transform:capitalize}' +
    '#area-cam-b{position:fixed;z-index:2147483600;left:0;right:0;top:0;padding:8px 12px 10px;background:#ffcf5c;color:#2a1a00;font:700 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}#area-cam-b[hidden]{display:none}#area-cam-b div{margin-top:6px;flex-wrap:nowrap;overflow-x:auto}#area-cam-b button{background:#fff3cf;flex:none}' +
    '#otra-elegir,.plantas-sel,#m-maqueta,a#m-lectura,#ia-c{display:none!important}' +
    '#area-ej{border:2px dashed #ffcf5c;border-radius:14px;padding:12px;margin:0 0 14px;background:rgba(255,207,92,.1);font-size:14px}#area-ej b{display:block;margin-bottom:8px}#area-ej div{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '#area-ej button{min-height:44px;border-radius:11px;border:1px solid rgba(255,207,92,.7);background:rgba(255,207,92,.16);color:inherit;font:700 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;padding:6px 8px}#area-ej button:hover{background:rgba(255,207,92,.32)}#area-ej button:focus-visible{outline:3px solid #ffcf5c;outline-offset:1px}#area-ej button[aria-pressed=true]{background:#ffcf5c;color:#2a1a00}#area-ej button[disabled]{opacity:.55;cursor:default}#area-ej p{margin:10px 0 0;font-size:14px;line-height:1.45}#area-ej p:empty{display:none}';
  function franja() {
    if (document.getElementById('area-tira')) return;
    var s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
    var d = document.createElement('div'); d.id = 'area-tira'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Área de pruebas');
    d.innerHTML = '<span class="q"><b>Área de pruebas</b> · todo es inventado</span><span class="ap" role="group" aria-label="Ver como">' +
      PAPELES.map(function (p) { return '<button type="button" data-papel="' + p[0] + '" aria-pressed="' + (p[0] === PAPEL) + '"><span class="l">' + p[1] + '</span><span class="c" aria-hidden="true">' + p[2] + '</span></button>'; }).join('') + '</span><a class="fin" href="area.html">Ver la guía</a>';
    document.body.insertBefore(d, document.body.firstChild);
    var alto = function () { document.documentElement.style.setProperty('--tira', d.offsetHeight + 'px'); };
    alto(); if (window.ResizeObserver) new ResizeObserver(alto).observe(d);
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
    c.CA = { tipo_id: req.tipo_id, persona_id: per ? per.id : 0, vigencia: req.vigencia, empresa_id: ev.detail.empresa_id || 0 };
    var l = [['bien', 'Correcto'], ['vencido', 'Vencido'], ['otra', per ? 'De otra persona' : 'De otra empresa'], ['falta', 'Falta una persona'], ['grande', 'SUA de 300 personas'], ['borroso', 'Foto borrosa'], ['valorar', 'Con algo que valorar']]
      .filter(function (x) { return (x[0] !== 'vencido' || req.vigencia !== 'N') && (x[0] !== 'grande' || !per && /\bSUA\b/.test(req.nombre)) && (x[0] !== 'falta' || req.lista === 'S') && (x[0] !== 'valorar' || req.medico); });
    c.innerHTML = '<b>¿Sin documento a la mano? Usa uno de ejemplo:</b><div>' + l.map(function (x) { return '<button type="button" data-caso="' + x[0] + '" aria-pressed="false">' + x[1] + '</button>'; }).join('') + '</div><p role="status"></p>';
    PIDE++;
  }
  function usar(ev) {
    var b = ev.target.closest('[data-caso]'); if (!b) return;
    var c = document.getElementById('area-ej'), D = c.CA, bs = [].slice.call(c.querySelectorAll('button')), p = c.querySelector('p'), n = ++PIDE;
    bs.forEach(function (x) { x.disabled = true; x.setAttribute('aria-pressed', String(x === b)); }); p.textContent = 'Preparando el documento…';
    pedir('EJEMPLO', { empresa_id: D.empresa_id || EMP, tipo_id: D.tipo_id, persona_id: D.persona_id, caso: b.getAttribute('data-caso') }).then(function (r) {
      if (n !== PIDE) return;                                              // ya se abrió otra ventana
      if (r.status !== 'success') throw new Error(r.message || 'No se pudo preparar.');
      // Se quitan las hojas que hubiera y entra ésta como si se hubiera elegido del teléfono
      for (var x; (x = document.querySelector('#dsub-hojas [data-qh]'));) x.click();
      var dt = new DataTransfer();
      r.hojas.forEach(function (h) { var t = atob(h.jpg), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); dt.items.add(new File([a], h.nombre, { type: /\.pdf$/.test(h.nombre) ? 'application/pdf' : 'image/jpeg' })); });
      var inp = document.getElementById('dsub-a'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
      [['dsub-fecha', r.fecha], ['dsub-vence', r.vence]].forEach(function (y) { var i = document.getElementById(y[0]); i.value = y[1] || ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
      p.textContent = r.texto; bs.forEach(function (y) { y.disabled = false; });
    }).catch(function (e) { if (n !== PIDE) return; bs.forEach(function (y) { y.disabled = false; y.setAttribute('aria-pressed', 'false'); }); p.textContent = e.message || 'No se pudo preparar.'; });
  }
  document.addEventListener('ca-subir', ejemplos);

  /* ── La cámara de prueba de la caseta: el lector de verdad, pero lo que «ve» es el QR de la persona que se toca ── */
  function camaraDePrueba() {
    var main = document.querySelector('main') || document.body, c = document.createElement('div'), GENTE = [], real = null, lienzo = null, G = null, img = null, vigila = 0, quita = 0;
    c.id = 'area-cam'; c.innerHTML = '<b>¿Sin cámara o sin el QR impreso?</b><span>Usa la cámara de prueba: toca a una persona y la caseta lee su QR.</span><div></div>';
    main.insertBefore(c, main.firstChild);
    var barra = document.createElement('div'); barra.id = 'area-cam-b'; barra.hidden = true; barra.innerHTML = '<span>Cámara de prueba. Que pase:</span><div></div>'; document.body.appendChild(barra);
    function corto(n) { var x = n.split(' '); return x[0] + ' ' + (x.length > 2 ? x[x.length - 2] : x[1] || ''); }
    function pinta() {
      if (!lienzo) return;
      G.fillStyle = '#b9c4cf'; G.fillRect(0, 0, 720, 1280); G.fillStyle = '#8e9cab'; G.beginPath(); G.arc(360, 430, 130, 0, 7); G.fill(); G.beginPath(); G.ellipse(360, 860, 250, 270, 0, 0, 7); G.fill();
      if (img) { G.fillStyle = '#fff'; G.fillRect(188, 758, 344, 344); G.drawImage(img, 220, 790, 280, 280); }
      setTimeout(pinta, 60);
    }
    function pasa(p) {
      var i = new Image(); clearTimeout(quita);
      i.onload = function () { img = i; quita = setTimeout(function () { img = null; }, 2600); };
      i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="560" viewBox="0 0 ' + p.qr.n + ' ' + p.qr.n + '" shape-rendering="crispEdges"><path d="' + p.qr.d + '"/></svg>');
    }
    function abierto() { var l = document.getElementById('lqr'); return !!l && !l.hidden; }
    function usarla(p) {
      var md = navigator.mediaDevices; if (!md || !HTMLCanvasElement.prototype.captureStream) { c.querySelector('span').textContent = 'Este navegador no la permite: usa la cámara y el QR de la persona (lo descarga la empresa en «Personal»).'; return; }
      lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280; G = lienzo.getContext('2d'); pinta();
      if (!real) { real = md.getUserMedia; md.getUserMedia = function () { return Promise.resolve(lienzo.captureStream(15)); }; }
      var b = document.getElementById('btn-carril-auto'); if (b) b.click();
      var t0 = Date.now(), listo = false;
      clearInterval(vigila); vigila = setInterval(function () {
        if (!listo) { if (abierto()) { listo = true; barra.hidden = false; setTimeout(function () { pasa(p); }, 1200); } else if (Date.now() - t0 > 15000) cerrar(); return; }
        if (!abierto()) cerrar();
      }, 250);
    }
    function cerrar() { clearInterval(vigila); clearTimeout(quita); barra.hidden = true; img = null; lienzo = null; if (real) { navigator.mediaDevices.getUserMedia = real; real = null; } }
    function botones(d) { d.innerHTML = GENTE.map(function (p, i) { return '<button type="button" data-pasa="' + i + '" title="' + esc(p.nombre + ' · ' + p.empresa) + '">' + esc(corto(p.nombre)) + '</button>'; }).join(''); }
    c.addEventListener('click', function (ev) { var b = ev.target.closest('[data-pasa]'); if (b) usarla(GENTE[+b.getAttribute('data-pasa')]); });
    barra.addEventListener('click', function (ev) { var b = ev.target.closest('[data-pasa]'); if (b) pasa(GENTE[+b.getAttribute('data-pasa')]); });
    pedir('QR').then(function (r) { if (r.status !== 'success' || !r.personas.length) { c.remove(); return; } GENTE = r.personas; botones(c.querySelector('div')); botones(barra.querySelector('div')); }).catch(function () { c.remove(); });
  }
  if (pagina === 'accesos.html') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', camaraDePrueba); else camaraDePrueba(); }
  if (document.body) franja(); else document.addEventListener('DOMContentLoaded', franja);
})();
