/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Vista previa de los perfiles (la planta con la regla vistaPerfiles: CDU)

   Pedido del usuario: «en planta CDU, en el perfil de [Administración AVBA], se pueda visualizar cómo queda el perfil del guardia, cómo queda
   el perfil del encargado de planta, y así con todos los perfiles que existen, para tener una idea cada que hagamos una
   modificación, desde ese mismo perfil poder acceder a todos».

   Administración AVBA elige en perfiles.html una cuenta (o la de ejemplo de un perfil) y, en ESTA PESTAÑA, cada página se abre
   como la ve esa cuenta, con la sesión de Administración:
     · La sesión que leen las páginas (ca_sesion) es la de esa cuenta, con el token de Administración y sin llave de subida. La
       sesión de verdad no se toca: «Salir» de esa cuenta (o que una página quite la sesión) sólo termina la vista previa.
     · Lo que las páginas guardan en el equipo (localStorage «ca_…» e IndexedDB «ca_accesos») se guarda aparte, en esta pestaña
       («vp~…»), y se borra al salir: no se mezcla con lo de Administración ni con lo de la tableta (su cola sin señal, cómo
       registra el equipo…). La base local de fotografías (IndexedDB «ca_base») es de la planta y se usa la misma.
     · Cada llamada a la API de esta planta lleva X-Vista-Previa (api/VistaPrevia.php: el servidor responde como esa cuenta, con
       las reglas de su perfil) y lo que no es consulta ni se manda: responde «Vista previa: aquí sólo se ve…».
     · Un marco y una etiqueta ámbar dicen que es una vista previa y el botón 👁 (abajo) da «Ver otro perfil» y «Salir».
   Va en cada página justo DESPUÉS de js/planta.js (en <head>, antes de cualquier otro programa). En login.html y perfiles.html
   la vista previa termina sola: ahí siempre es Administración.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var CLAVE = 'ca_vista_previa';          // en sessionStorage: sólo esta pestaña (js/planta.js le pone el prefijo de la planta)
  var SESION = 'ca_sesion';               // window.CA_SESION todavía no existe (js/destinos.js va después)
  var NS = 'vp~';                          // lo que el equipo guarda durante la vista previa (en sessionStorage, aparte)
  var BASE_COMPARTIDA = /^ca_(?:[a-z0-9]+_)?base$/;   // la base local de fotografías (js/base-local.js): es de la planta

  var S = window.Storage && window.Storage.prototype;
  if (!S) return;
  // Las de siempre (en CDU, las de js/planta.js: con el prefijo de la planta), antes de cambiarlas
  var get = S.getItem, set = S.setItem, rem = S.removeItem;
  var pre = (window.CA_PLANTA && window.CA_PLANTA.prefijo) || 'ca_';
  function fisica(k) { k = String(k); return k.indexOf('ca_') === 0 && k.indexOf(pre) !== 0 ? pre + k.slice(3) : k; }
  function ls() { try { return window.localStorage; } catch (e) { return null; } }
  function ss() { try { return window.sessionStorage; } catch (e) { return null; } }

  function leerEstado() { try { return JSON.parse(get.call(ss(), CLAVE) || 'null'); } catch (e) { return null; } }
  function guardarEstado(e) { try { set.call(ss(), CLAVE, JSON.stringify(e)); } catch (x) {} }
  function sesionReal() { try { return JSON.parse(get.call(ls(), SESION) || 'null'); } catch (e) { return null; } }

  /** Borra lo que se guardó aparte durante la vista previa (sessionStorage «vp~…» y las bases IndexedDB «vp~…»). Una base que
      la página todavía tiene abierta se borra al cerrarla; por si no alcanzó, también se borran al empezar la siguiente. */
  var BDS = ['ca_accesos'];               // la cola sin señal y las fotos de las credenciales (accesos.html, js/pendientes.js)
  function limpiar(e) {
    var s = ss();
    if (s) {
      var quitar = [];
      for (var i = 0; i < s.length; i++) { var k = s.key(i); if (k && k.indexOf(NS) === 0) quitar.push(k); }
      quitar.forEach(function (k) { try { rem.call(s, k); } catch (x) {} });
    }
    var F = window.IDBFactory && window.IDBFactory.prototype, idb = null;
    try { idb = window.indexedDB; } catch (x) {}
    if (!F || !idb) return;
    var borrar = F.__vpBorrar || F.deleteDatabase, nombres = {};
    BDS.forEach(function (n) { nombres[NS + fisica(n)] = 1; });
    ((e && e.bds) || []).forEach(function (n) { nombres[n] = 1; });
    Object.keys(nombres).forEach(function (n) { try { borrar.call(idb, n); } catch (x) {} });
    try { if (idb.databases) idb.databases().then(function (l) { (l || []).forEach(function (d) { if (d && d.name && d.name.indexOf(NS) === 0 && !nombres[d.name]) borrar.call(idb, d.name); }); }, function () {}); } catch (x) {}
  }
  /** Termina la vista previa (la sesión de Administración sigue como estaba) y, si se pide, va a esa página. */
  function terminar(irA) {
    var e = leerEstado();
    try { rem.call(ss(), CLAVE); } catch (x) {}
    limpiar(e);
    if (window.CA_VISTA_PREVIA) window.CA_VISTA_PREVIA.activa = false;
    if (irA) location.href = irA;
  }
  /** Empieza la vista previa en esta pestaña (perfiles.html, ya con lo que dijo el servidor de esa cuenta). */
  function empezar(e) {
    terminar();
    var real = sesionReal() || {};
    guardarEstado({ como: String(e.como), admin: real.usuario || '', sesion: e.sesion || {}, acciones: e.acciones || [], bds: [], visto: false });
  }

  window.CA_VISTA_PREVIA = { activa: false, estado: null, empezar: empezar, terminar: terminar };

  var pagina = String(location.pathname || '').split('/').pop() || 'index.html';
  var estado = leerEstado();
  if (!estado) return;
  // En el inicio de sesión y en la lista de perfiles siempre es Administración: ahí la vista previa termina
  if (pagina === 'login.html' || pagina === 'perfiles.html') { terminar(); return; }
  // La vista previa es de quien la empezó: si en este navegador ya hay otra sesión (o ninguna), termina
  var real = sesionReal();
  if (!real || !real.token || real.rol !== 'ADMIN' || (estado.admin && real.usuario !== estado.admin)) { terminar(); return; }

  window.CA_VISTA_PREVIA.activa = true;
  window.CA_VISTA_PREVIA.estado = estado;
  var vista = estado.sesion || {};

  /** La sesión que leen las páginas: la de la cuenta que se está viendo, con el token de Administración y sin llave de subida. */
  function sesionVista() {
    var r = sesionReal() || {};
    return Object.assign({}, vista, { token: r.token, llave_envio: '', base_local: r.base_local, vista_previa: true });
  }
  /** Lo que una página guarda en la sesión (su turno, su modo…) se queda en la vista previa; nunca cambia quién es ni la de verdad. */
  function mezclarSesion(v) {
    try {
      var o = JSON.parse(v) || {};
      Object.keys(o).forEach(function (k) { if (['token', 'llave_envio', 'usuario', 'rol', 'vista_previa'].indexOf(k) < 0) vista[k] = o[k]; });
      estado.sesion = vista; guardarEstado(estado);
    } catch (e) {}
  }
  var esSesion = function (k) { return fisica(k) === fisica(SESION); };
  var delEquipo = function (st, k) { return st === ls() && String(k).indexOf('ca_') === 0; };

  /* ── localStorage: la sesión de la vista previa y lo demás aparte ── */
  S.getItem = function (k) {
    if (delEquipo(this, k)) return esSesion(k) ? JSON.stringify(sesionVista()) : get.call(ss(), NS + fisica(k));
    return get.apply(this, arguments);
  };
  S.setItem = function (k, v) {
    if (delEquipo(this, k)) { if (esSesion(k)) { mezclarSesion(v); return; } return set.call(ss(), NS + fisica(k), v); }
    return set.apply(this, arguments);
  };
  S.removeItem = function (k) {
    if (delEquipo(this, k)) { if (esSesion(k)) { terminar(); return; } return rem.call(ss(), NS + fisica(k)); }
    return rem.apply(this, arguments);
  };

  /* ── IndexedDB: la cola sin señal y las fotos de las credenciales, aparte (la base local de fotografías, la misma) ── */
  var F = window.IDBFactory && window.IDBFactory.prototype;
  if (F && !F.__vpBorrar) {
    var abrir = F.open, borrar = F.deleteDatabase;
    F.__vpBorrar = borrar;
    var nombreBD = function (n) {
      var f = fisica(n);
      if (String(n).indexOf('ca_') !== 0 || BASE_COMPARTIDA.test(f)) return n;
      if ((estado.bds || []).indexOf(NS + f) < 0) { estado.bds = (estado.bds || []).concat(NS + f); guardarEstado(estado); }
      return NS + f;
    };
    F.open = function (n) { var a = Array.prototype.slice.call(arguments); a[0] = nombreBD(n); return abrir.apply(this, a); };
    F.deleteDatabase = function (n) { return borrar.call(this, nombreBD(n)); };
  }

  /* ── La API de esta planta: como esa cuenta; lo que no es consulta no se manda ── */
  var API = (location.pathname || '/').replace(/[^\/]*$/, '') + 'api/index.php';
  var SIN_SESION = ['APP_ANUNCIADA'];
  var nombreCuenta = function () { return vista.ejemplo ? 'una cuenta de ejemplo de «' + (vista.nombre_rol || vista.rol) + '»' : (vista.nombre || vista.usuario || 'esa cuenta'); };
  var soloVer = function () { return 'Vista previa: aquí sólo se ve cómo lo ve ' + nombreCuenta() + '; no se registra ni se cambia nada.'; };
  function respuesta(obj, codigo) { return new Response(JSON.stringify(obj), { status: codigo || 200, headers: { 'Content-Type': 'application/json' } }); }
  function accionDe(u, init) {
    var a = u.searchParams.get('action');
    if (a) return a;
    var b = init && init.body;
    try {
      if (typeof b === 'string') return (JSON.parse(b) || {}).action || '';
      if (b && typeof b.get === 'function') return String(b.get('action') || '');
    } catch (e) {}
    return '';
  }
  var fetch0 = window.fetch;
  if (typeof fetch0 === 'function') {
    window.fetch = function (input, init) {
      var conCambio = false;
      try {
        var esReq = typeof Request !== 'undefined' && input instanceof Request;
        var u = new URL(esReq ? input.url : String(input), location.href);
        if (u.origin === location.origin && u.pathname === API) {
          var accion = accionDe(u, init);
          // «Salir» de la cuenta que se está viendo: termina la vista previa (la sesión de Administración sigue)
          if (accion === 'LOGOUT') { terminar(); return Promise.resolve(respuesta({ status: 'success', vista_previa: true })); }
          var permitidas = (estado.acciones || []).concat(SIN_SESION);
          if (permitidas.indexOf(accion) < 0) return Promise.resolve(respuesta({ status: 'error', codigo: 'VISTA_PREVIA', message: soloVer() }, 403));
          // «Cargar Excel» (PADRON_IMPORTAR) y «Cargar permisos» (PERMISOS_IMPORTAR): la revisión sí se ve; guardar no se manda (el servidor tampoco lo acepta)
          var cuerpo = init && init.body;
          if ((accion === 'PADRON_IMPORTAR' || accion === 'PERMISOS_IMPORTAR') && cuerpo && typeof cuerpo.get === 'function' && String(cuerpo.get('modo') || 'revisar') !== 'revisar')
            return Promise.resolve(respuesta({ status: 'error', codigo: 'VISTA_PREVIA', message: soloVer() }, 403));
          init = Object.assign({}, init || {});
          var h = new Headers(init.headers || (esReq ? input.headers : undefined) || {});
          h.set('X-Vista-Previa', String(estado.como));
          init.headers = h;
          if (esReq) return fetch0.call(window, new Request(input, init));
          conCambio = true;
        }
      } catch (e) {}
      return fetch0.apply(window, conCambio || arguments.length > 1 ? [input, init] : [input]);
    };
  }

  /* ── El aviso: un marco ámbar, su etiqueta arriba y el botón 👁 (abajo) con «Ver otro perfil» y «Salir» ── */
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pintar() {
    if (document.getElementById('vp-marco')) return;
    document.documentElement.classList.add('vista-previa');
    var st = document.createElement('style');
    st.id = 'vp-estilo';
    st.textContent =
      '#vp-marco{position:fixed;inset:0;border:4px solid #F59E0B;pointer-events:none;z-index:2147483600}' +
      '#vp-etiqueta{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483601;pointer-events:none;background:#F59E0B;color:#2B1A00;' +
        'font:800 11px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.04em;padding:2px 12px 3px;border-radius:0 0 9px 9px;' +
        'white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}' +
      '#vp-boton{position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:2147483602;width:48px;height:48px;border-radius:50%;' +
        'border:2px solid #fff;background:#F59E0B;color:#2B1A00;font-size:22px;line-height:1;box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer;padding:0}' +
      '#vp-panel{position:fixed;left:10px;bottom:calc(68px + env(safe-area-inset-bottom,0px));z-index:2147483602;width:min(360px,calc(100vw - 20px));' +
        'background:#FFFBEB;color:#2B1A00;border:2px solid #F59E0B;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.28);padding:12px 14px;' +
        'font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left}' +
      '#vp-panel[hidden]{display:none}#vp-panel b{color:#5C3800}#vp-panel p{margin:0 0 6px}' +
      '#vp-panel .vp-acc{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}' +
      '#vp-panel button{font:700 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:9px 12px;border-radius:9px;border:1px solid #D97706;' +
        'background:#fff;color:#7C2D12;cursor:pointer}' +
      '#vp-panel button.vp-salir{background:#F59E0B;color:#2B1A00;border-color:#F59E0B}' +
      // Con la cámara del lector de QR abierta, el botón no tapa sus botones
      'html.lqr-abierto #vp-boton,html.lqr-abierto #vp-panel{display:none}';
    (document.head || document.documentElement).appendChild(st);
    var perfil = vista.nombre_rol || vista.rol || '';
    var marco = document.createElement('div'); marco.id = 'vp-marco'; marco.setAttribute('aria-hidden', 'true');
    var et = document.createElement('div'); et.id = 'vp-etiqueta'; et.setAttribute('aria-hidden', 'true');
    et.textContent = '👁 VISTA PREVIA · ' + String(perfil).toUpperCase();
    var b = document.createElement('button'); b.id = 'vp-boton'; b.type = 'button'; b.textContent = '👁';
    b.setAttribute('aria-label', 'Vista previa: ver otro perfil o salir'); b.setAttribute('aria-expanded', 'false');
    var p = document.createElement('div'); p.id = 'vp-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Vista previa');
    p.innerHTML = '<p>👁 <b>Vista previa</b>: así ve el sistema ' + (vista.ejemplo ? 'una <b>cuenta de ejemplo</b>' :
        '<b>' + esc(vista.nombre || vista.usuario) + '</b>' + (vista.usuario ? ' (' + esc(vista.usuario) + ')' : '')) +
      ' · <b>' + esc(perfil) + '</b>.</p><p>Aquí sólo se ve: si tocas sus botones verás lo mismo que esa cuenta (p. ej. «ENTRADA REGISTRADA»), ' +
      'pero <b>nada llega al servidor</b>: no se registra ni se cambia nada.</p>' +
      '<div class="vp-acc"><button type="button" id="vp-otro">Ver otro perfil</button>' +
      '<button type="button" class="vp-salir" id="vp-salir">Salir de la vista previa</button></div>';
    function abrir(si) { p.hidden = !si; b.setAttribute('aria-expanded', si ? 'true' : 'false'); }
    b.addEventListener('click', function () { abrir(p.hidden); });
    p.querySelector('#vp-otro').addEventListener('click', function () { terminar('perfiles.html'); });
    p.querySelector('#vp-salir').addEventListener('click', function () { terminar('index.html'); });
    document.body.appendChild(marco); document.body.appendChild(et); document.body.appendChild(p); document.body.appendChild(b);
    // La primera página de la vista previa la explica abierta; después, sólo el botón
    abrir(!estado.visto);
    if (!estado.visto) { estado.visto = true; guardarEstado(estado); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar); else pintar();
})();
