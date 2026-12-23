/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la app avisa cuando hay una versión nueva y se actualiza con un botón

   Sólo hace algo DENTRO de la app (Capacitor con el plugin LectorTarjeta); en un navegador no pinta nada.
   Las pantallas no van dentro de la app (se abren del sitio), así que casi todos los cambios llegan solos;
   la app sólo cambia cuando cambia el lector de la credencial (la cámara). Para esos casos:

   PUBLICADA y ANUNCIADA no son lo mismo. Cada compilación de la app se publica en el sitio junto con
   descargas/avba-control-accesos.json ({ version, bytes, sha256, firma, fecha }), pero el aviso sólo sale solo
   cuando la versión instalada es menor que la ANUNCIADA: la regla appMinima del lector (api/accesos-tarjeta.json),
   que se sube a mano después de probar la versión en un teléfono. Así una compilación sin probar no le sale a todo
   el personal a media jornada. «Buscar actualización» ofrece la última PUBLICADA (con él se prueba una versión
   nueva). Nunca se ofrece una versión que no esté publicada; si el .json no se pudo leer, vale sólo la regla.

   LA VERSIÓN ANUNCIADA SE LE PREGUNTA AL SERVIDOR (APP_ANUNCIADA, sin sesión: cualquier cuenta, también en el
   inicio de sesión) al abrir, cada 10 minutos y al volver a la app. Antes sólo llegaba con las reglas del lector, que
   la caseta baja al abrirse: una tableta que se queda abierta días no se enteraba. Sin señal vale la última que se
   supo (ca_app_anunciada) o la de las reglas (ca_tarjeta_reglas).

   EL AVISO ES FIJO Y DISCRETO (pedido del usuario: «una leyenda fija en la parte superior, un tanto discreta, que no
   sea muy invasiva, pero que sí sea fija»): una línea arriba (#app-aviso), «⬆ Hay una versión nueva de la app
   (versión N). [Actualizar]», que no se cierra ni se va con el scroll. La página con encabezado fijo le da su lugar
   dentro del encabezado (<div id="app-aviso" hidden>, la caseta); en las demás es una franja fija arriba. Al tocar
   «Actualizar» se abre (#app-nueva) con lo que hay que saber y los pasos; «Después» la regresa a una línea. Donde la
   página le dio lugar, sin nada que actualizar queda «App versión N · Buscar actualización» (#app-al-dia). Abajo de
   la página (#app-version) también quedan la versión y el botón. En la lectura continua la cámara tapa la página: la
   caseta agrega un renglón al panel de cada lectura (CA_APP.pendiente()).

   Al abrirse:
     · la app que sabe actualizarse (disponible().actualiza): «Actualizar ahora» → LectorTarjeta.actualizar():
       baja la APK, la comprueba y abre el instalador de Android, que siempre pide confirmar («¿Actualizar
       esta app?»); el avance llega con el evento «actualizacion» ({ estado: descargando | verificando |
       instalando | al_dia | error, porcentaje (-1: no se sabe), mensaje, codigo }).
       Si Android todavía no le permite instalar apps (disponible().instala === false), primero explica qué
       activar y abre ese ajuste; al volver sigue sola (en Android 11 el teléfono cierra la app al permitirlo:
       al abrirla otra vez continúa, ca_app_actualizar). Sin noticias en 2 minutos, deja intentarlo de nuevo.
     · la app anterior: «Descargar la versión nueva» → abre la APK en el navegador (LectorTarjeta.abrir).
       Esa salida queda siempre a la mano («o descárgala con el navegador»).
   Nunca baja nada sola (datos móviles) ni instala sola: instalar cierra la app, y eso lo decide quien la
   está usando.

   window.CA_APP: revisar(aMano), pendiente() (la versión que falta instalar: N, -1 si no se sabe cuál, 0 nada) y
   antesDeLeer() (una promesa: la caseta la espera antes de abrir sola la lectura continua, porque la cámara taparía el
   aviso; se cumple en cuanto no hay nada que ofrecer, al tocar «Después» o, si nadie decide, al minuto —y por 8 horas
   ya no espera—: el equipo fijo siempre vuelve a leer solo).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LectorTarjeta;
  if (!P || typeof P.disponible !== 'function') return;

  // Las apps se publican sólo en la carpeta de ATC (controlaccesos/descargas): desde otra planta (controlaccesos-cdu) se bajan de ahí.
  // La app propia de una planta (la de CDU, js/planta.js: CA_PLANTA.app 'cdu') tiene SUS archivos (avba-control-accesos-cdu.apk y
  // .json) y SU versión anunciada (APP_ANUNCIADA con app=cdu: la regla appMinimaCdu): una versión de una no toca a la otra.
  var DESCARGAS = (function () { var m = /^(.*\/)controlaccesos-[a-z0-9]+\//i.exec(location.pathname); return (m ? m[1] + 'controlaccesos/' : '') + 'descargas/'; })();
  var APP_DE = window.CA_PLANTA && CA_PLANTA.app && CA_PLANTA.app !== 'atc' ? CA_PLANTA.app : '';
  var ARCHIVO = 'avba-control-accesos' + (APP_DE ? '-' + APP_DE : '');
  var REGLA = 'appMinima' + (APP_DE ? APP_DE.charAt(0).toUpperCase() + APP_DE.slice(1) : '');     // appMinima | appMinimaCdu
  var NOMBRE_APP = APP_DE ? 'AVBA ' + APP_DE.toUpperCase() : 'AVBA Control de Accesos';            // como sale en la tableta
  var APK = new URL(DESCARGAS + ARCHIVO + '.apk', location.href).href;
  var INFO = new URL(DESCARGAS + ARCHIVO + '.json', location.href).href;
  var API = new URL('api/index.php', location.href).href;
  // La versión anunciada la dice la planta de la app: la de ATC, ATC (también en una tableta que la usa en otra planta); la propia de una planta, ésa
  var API_APP = APP_DE ? API : new URL(DESCARGAS.replace(/descargas\/$/, '') + 'api/index.php', location.href).href;
  var CADA = 10 * 60000, HORAS_DESPUES = 8, SIN_NOTICIAS = 2 * 60000, MIN_PERMISO = 10;
  var ESPERA_LEER = +window.CA_APP_ESPERA_LEER || 60000;                     // (las pruebas lo acortan)
  var CLAVE_DESPUES = 'ca_app_despues', CLAVE_SEGUIR = 'ca_app_actualizar', CLAVE_VERSION = 'ca_app_version', CLAVE_ANUNCIADA = 'ca_app_anunciada';
  var app = null, pub = null, anun = null, estado = { paso: 'reposo' }, buscada = false, abierto = false, pie = null;
  var ultima = 0, oyendo = false, tAviso = 0, tEspera = 0, esperan = [];

  function leer(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function soloHex(t) { return String(t || '').replace(/[^0-9a-f]/gi, '').toUpperCase(); }
  function megas(b) { return b > 0 ? Math.max(1, Math.round(b / 1048576)) + ' MB' : ''; }
  /** Un fetch que sin señal no se queda esperando (8 s) y que nunca falla: null si no se pudo. */
  function pedirJson(url) {
    var corte = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (corte) corte.abort(); }, 8000);
    return fetch(url, { cache: 'no-store', signal: corte ? corte.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) { clearTimeout(t); return j; });
  }

  /** La versión publicada: { version, bytes, sha256, firma, fecha } o null si no se pudo saber. */
  function publicada() {
    return pedirJson(INFO + '?t=' + Date.now()).then(function (j) { return j && +j.version > 0 ? j : null; });
  }
  /** La versión anunciada según el servidor (un número), o null si no se pudo saber. */
  function anunciadaServidor() {
    return pedirJson(API_APP + '?action=APP_ANUNCIADA' + (APP_DE ? '&app=' + APP_DE : '') + '&t=' + Date.now()).then(function (j) {
      return j && j.status === 'success' && isFinite(+j.version) ? +j.version : null;
    });
  }
  /** La versión anunciada: la que dijo el servidor; sin señal, la última que se supo o la de las reglas del lector. */
  function anunciada() {
    if (anun !== null) return anun;
    return Math.max(+leer(CLAVE_ANUNCIADA) || 0, +((leer('ca_tarjeta_reglas') || {})[REGLA]) || 0);
  }
  /**
   * Qué ofrecer: 0 nada; N la versión publicada (más nueva que la instalada y ya anunciada, o buscada a mano);
   * -1 hay una anunciada más nueva pero no se pudo leer cuál está publicada.
   */
  function nueva() {
    if (!app) return 0;
    var v = +app.version || 0, falta = v < anunciada();
    if (!pub) return falta ? -1 : 0;
    if (+pub.version <= v) return 0;                       // nunca se ofrece más de lo publicado
    return falta || buscada ? +pub.version : 0;
  }
  /** La APK publicada está firmada con otra llave que la app instalada: Android no la deja instalar encima. */
  function otraFirma() {
    var a = soloHex(app && app.firma), b = soloHex(pub && pub.firma);
    return !!a && !!b && a !== b;
  }
  /** La versión que falta instalar (N, o -1 si no se sabe cuál), o 0. Para el renglón del panel de la cámara. */
  function pendiente() { var n = nueva(); return n !== 0 && !otraFirma() ? n : 0; }
  /** Se tocó «Después» (o el equipo fijo ya esperó): por 8 horas la cámara ya no espera. El aviso sigue arriba. */
  function pospuesta(n) {
    var d = leer(CLAVE_DESPUES);
    return !!d && d.v === n && Date.now() - d.t < HORAS_DESPUES * 3600e3;
  }
  /** ¿Hay que darle un momento al aviso antes de que la cámara lo tape? Sin poder saber qué hay publicado, no. */
  function ofreciendo() {
    var n = nueva();
    return estado.paso === 'reposo' ? n > 0 && !pospuesta(n) && !otraFirma() : true;
  }

  /* ── Diagnóstico: lo que la app anotó cuando la pantalla se trabó o Android la cerró (Vigilante.java) se manda al
        servidor con la sesión que haya (APP_DIAGNOSTICO); lo que llegó se borra del teléfono. Una app anterior no tiene
        el método: no pasa nada. Administración lo lee en diagnostico.html. ── */
  var subiendoDiag = false;
  function sesionToken() { var s = leer(window.CA_SESION || 'ca_sesion'); return s && s.token ? s.token : null; }
  function subirDiagnosticos() {
    if (!P || subiendoDiag || !app || !app.diagnostico) return;
    var tok = sesionToken();
    if (!tok) return;
    subiendoDiag = true;
    Promise.resolve().then(function () { return P.diagnosticos(); }).then(function (r) {
      var reportes = r && r.reportes && r.reportes.length ? r.reportes.slice(0, 20) : [];
      if (!reportes.length) return null;
      return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                          body: JSON.stringify({ action: 'APP_DIAGNOSTICO', payload: { reportes: reportes } }) })
        .then(function (x) { return x.ok ? x.json() : null; })
        .then(function (j) { if (j && j.status === 'success' && j.uids && j.uids.length) return P.diagnosticosEnviados({ uids: j.uids }); });
    }).catch(function () {}).then(function () { subiendoDiag = false; });
  }

  function revisar(aMano) {
    ultima = Date.now();
    return Promise.all([Promise.resolve().then(function () { return P.disponible(); }).catch(function () { return null; }), publicada(), anunciadaServidor()]).then(function (x) {
      if (x[0]) app = x[0];
      try { subirDiagnosticos(); } catch (e) {}
      pub = x[1];
      if (x[2] !== null) { anun = x[2]; guardar(CLAVE_ANUNCIADA, anun); }
      if (aMano) { buscada = true; guardar(CLAVE_DESPUES, null); }   // «Buscar actualización» ofrece la última publicada
      pintar();
      recienActualizada();
      if (aMano) avisar(nueva() ? 'Hay una versión nueva: toca «Actualizar» arriba.'
                                : (!pub && navigator.onLine === false ? 'No se pudo revisar: sin conexión.' : 'Ya tienes la versión más nueva de la app.'));
    });
  }
  /** Al abrir la app ya actualizada: lo dice una vez. */
  function recienActualizada() {
    var v = app ? +app.version || 0 : 0; if (!v) return;
    var antes = +leer(CLAVE_VERSION) || 0;
    if (antes !== v) guardar(CLAVE_VERSION, v);
    if (antes && antes < v) avisar('✔ App actualizada a la versión ' + v + '.', 12000);
  }

  /* ── El aviso fijo de arriba ── */
  var CSS = '#app-aviso[data-app]{position:sticky;top:0;z-index:60;background:#fff3cd;border-bottom:1px solid #e0b84a;box-shadow:0 1px 6px rgba(0,0,0,.08)}' +
    '#app-nueva{color:#3d2f00;font:600 13.5px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:7px 12px;overflow-wrap:anywhere;text-align:left}' +
    '#app-aviso:not([data-app]) #app-nueva{background:#fff3cd;border-radius:10px;padding:6px 10px;margin-top:8px}' +
    '#app-nueva .linea{display:flex;align-items:center;justify-content:space-between;gap:6px 10px;flex-wrap:wrap}' +
    '#app-nueva .chico{border:0;border-radius:8px;padding:5px 14px;min-height:32px;font:800 13px system-ui,sans-serif;background:#0b3d75;color:#fff;cursor:pointer;flex-shrink:0}' +
    '#app-al-dia{font:500 12px/1.3 system-ui,sans-serif;opacity:.85;margin-top:4px}' +
    '#app-al-dia button{background:none;border:0;padding:4px 2px;color:inherit;font:700 12px system-ui,sans-serif;text-decoration:underline;cursor:pointer}' +
    '#app-aviso-msg{font-weight:700}';
  var BTN = 'border:0;border-radius:10px;padding:11px 16px;font:800 15px system-ui,sans-serif;cursor:pointer;background:#0b3d75;color:#fff;min-height:44px';
  var BTN2 = 'border:1.5px solid #0b3d75;border-radius:10px;padding:10px 14px;font:700 14px system-ui,sans-serif;cursor:pointer;background:#fff;color:#0b3d75;min-height:44px';
  var LIGA = 'display:block;background:none;border:0;padding:8px 0 2px;margin-top:4px;color:#0b3d75;font:600 13px system-ui,sans-serif;text-decoration:underline;cursor:pointer';
  function estilos() {
    if (document.getElementById('app-aviso-css')) return;
    var s = document.createElement('style'); s.id = 'app-aviso-css'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  /** Dónde va el aviso: el lugar que dio la página (en su encabezado fijo) o, si no hay, una franja fija arriba. */
  function lugar(crear) {
    var l = document.getElementById('app-aviso');
    if (!l && crear) {
      l = document.createElement('div'); l.id = 'app-aviso'; l.setAttribute('data-app', '1');
      document.body.insertBefore(l, document.body.firstChild);
    }
    if (l && !l.__oye) { l.__oye = true; l.addEventListener('click', alTocar); }
    return l;
  }
  function botones(h) { return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' + h + '</div>'; }
  function boton(a, t, principal) { return '<button type="button" data-a="' + a + '" style="' + (principal ? BTN : BTN2) + '">' + t + '</button>'; }
  function nota(t) { return '<div style="font-weight:500;font-size:13px;margin-top:6px">' + t + '</div>'; }
  var NO_SE_PIERDE = 'Lo guardado en este teléfono no se pierde.';

  function pintar() {
    pintarPie();
    if (!app) return;
    estilos();
    var n = nueva(), paso = estado.paso, hay = paso !== 'reposo' || n !== 0;
    var l = lugar(hay);
    if (!hay) {
      abierto = false;
      if (l && l.hasAttribute('data-app')) l.remove();                       // la franja que se puso: se quita
      else if (l) {                                                          // el lugar de la página: la versión y el botón
        l.hidden = false;
        l.innerHTML = '<div id="app-al-dia">App' + (+app.version ? ' versión ' + (+app.version) : '') +
          ' · <button type="button" data-a="buscar">Buscar actualización</button> <span id="app-aviso-msg" role="status"></span></div>';
      }
      soltarEspera();
      return;
    }
    l.hidden = false;
    var cual = n > 0 ? ' (versión ' + n + ')' : '', pesa = pub && megas(+pub.bytes) ? ' (' + megas(+pub.bytes) + '; mejor con Wi-Fi)' : '', h;
    if (paso === 'reposo' && !abierto) {
      // Una línea, fija: lo que hay y el botón para verlo
      h = otraFirma()
        ? '⚠ Hay una versión nueva de la app' + cual + ', pero <b>no se puede instalar encima de ésta</b>: avisa a Administración AVBA antes de desinstalar nada.'
        : '<div class="linea"><span>⬆ <b>Versión nueva de la app</b>' + (n > 0 ? ' (' + n + ')' : '') + '</span> <button type="button" class="chico" data-a="ver">Actualizar</button></div>';
    } else if (paso === 'permiso') {
      h = 'Para actualizar, Android pide un permiso <b>una sola vez</b>.' +
        nota('Se abre un ajuste: activa <b>«Permitir de esta fuente»</b> y regresa con la flecha ←. La actualización sigue sola.') +
        botones(boton('ajuste', 'Abrir el ajuste', true) + boton('despues', 'Después'));
    } else if (paso === 'esperando') {
      h = 'Activa <b>«Permitir de esta fuente»</b> y regresa con la flecha ←.' + nota('Si la app se cierra al activarlo, ábrela otra vez: la actualización sigue sola.');
    } else if (paso === 'descargando') {
      var sabe = +estado.porcentaje >= 0, p = sabe ? Math.max(0, Math.min(100, Math.round(+estado.porcentaje || 0))) : 0;   // -1: no se sabe cuánto pesa
      h = 'Descargando la versión nueva…' + (sabe ? ' ' + p + ' %' : '') +
        (sabe ? '<div style="height:8px;background:#f0dfa8;border-radius:5px;margin-top:8px;overflow:hidden"><div style="height:8px;width:' + p + '%;background:#0b3d75"></div></div>' : '') +
        nota('No cierres la app. Puedes seguir registrando mientras tanto.');
    } else if (paso === 'verificando') {
      h = 'Revisando lo descargado…';
    } else if (paso === 'instalando') {
      h = 'Android pregunta si quieres actualizar: toca <b>«Actualizar»</b>.' + nota('La app se va a cerrar: <b>ábrela otra vez</b> cuando termine. ' + NO_SE_PIERDE);
    } else if (paso === 'error') {
      h = '⚠ ' + esc(estado.mensaje || 'No se pudo actualizar la app.') +
        botones(boton('actualizar', 'Intentar otra vez', true) + boton('navegador', 'Descargarla con el navegador') + boton('despues', 'Después'));
    } else if (otraFirma()) {
      h = '⚠ Hay una versión nueva de la app' + cual + ', pero <b>no se puede instalar encima de ésta</b>.' +
        nota('Avisa a Administración AVBA antes de desinstalar nada: al desinstalar se pierde lo que este teléfono tenga guardado sin enviar.') +
        botones(boton('despues', 'Cerrar'));
    } else if (app.actualiza) {
      h = 'Hay una <b>versión nueva de la app</b>' + cual + '.' +
        nota('Tarda como un minuto' + pesa + '. Al terminar la app se cierra: ábrela otra vez. ' + NO_SE_PIERDE) +
        botones(boton('actualizar', 'Actualizar ahora', true) + boton('despues', 'Después')) +
        '<button type="button" data-a="navegador" style="' + LIGA + '">o descárgala con el navegador</button>';
    } else {
      h = 'Hay una <b>versión nueva de la app</b>' + cual + '.' +
        nota('Se abre el navegador y la descarga' + pesa + '. Cuando termine, tócala para instalarla (Android puede pedirte permiso). ' + NO_SE_PIERDE + ' ' +
             'Si Android dice «App no instalada», <b>no la desinstales</b>: avisa a Administración AVBA. Sólo esta vez: las siguientes se actualizan aquí mismo con un botón.') +
        botones(boton('navegador', 'Descargar la versión nueva', true) + boton('despues', 'Después'));
    }
    l.innerHTML = '<div id="app-nueva" role="status">' + h + '</div>';
    if (!ofreciendo()) soltarEspera();
  }

  /* ── Abajo de la página: qué versión es y el botón para buscar otra ── */
  function pintarPie() {
    if (!app) return;
    if (!pie) {
      pie = document.createElement('div');
      pie.id = 'app-version';
      pie.style.cssText = 'text-align:center;padding:14px 12px 20px;color:#6b7686;font:500 12.5px system-ui,sans-serif';
      pie.innerHTML = '<span></span> · <button type="button" style="background:none;border:0;color:#0b3d75;font:700 12.5px system-ui,sans-serif;text-decoration:underline;cursor:pointer;padding:6px 2px">Buscar actualización</button>' +
        '<div id="app-version-msg" style="margin-top:4px;font-weight:700" role="status"></div>';
      pie.addEventListener('click', function (ev) { if (ev.target.closest('button')) revisar(true); });
      document.body.appendChild(pie);
    }
    pie.firstChild.textContent = 'App ' + NOMBRE_APP + (+app.version ? ' · versión ' + (+app.version) : '');
  }
  /** Un mensaje corto, abajo y (donde la página le dio lugar arriba) junto a «Buscar actualización». */
  function avisar(t, ms) {
    ['app-version-msg', 'app-aviso-msg'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = t; });
    clearTimeout(tAviso);
    if (t) tAviso = setTimeout(function () { avisar(''); }, ms || 6000);
  }

  /* ── Los botones del aviso ── */
  function alTocar(ev) {
    var b = ev.target.closest('button[data-a]'); if (!b) return;
    var a = b.getAttribute('data-a');
    if (a === 'ver') { abierto = true; pintar(); return; }
    if (a === 'buscar') { revisar(true); return; }
    if (a === 'despues') {                                  // se regresa a una línea (sigue a la vista); la cámara ya no espera
      guardar(CLAVE_DESPUES, { v: nueva(), t: Date.now() }); guardar(CLAVE_SEGUIR, null);
      abierto = false; poner({ paso: 'reposo' }); soltarEspera(); return;
    }
    if (a === 'navegador') { enNavegador(); return; }
    if (a === 'ajuste') { pedir(true); return; }
    if (a === 'actualizar') actualizar();
  }
  function enNavegador() {
    if (typeof P.abrir !== 'function') { location.href = APK; return; }
    Promise.resolve().then(function () { return P.abrir({ url: APK }); }).catch(function () { location.href = APK; });
  }
  function actualizar() {
    if (!app || !app.actualiza || typeof P.actualizar !== 'function') { enNavegador(); return; }
    if (enCurso() || estado.paso === 'esperando') return;
    Promise.resolve().then(function () { return P.disponible(); }).catch(function () { return null; }).then(function (d) {
      if (d) app = d;
      if (enCurso() || estado.paso === 'esperando') return;
      if (app.instala === false) poner({ paso: 'permiso' });               // primero se explica qué va a pedir Android
      else pedir(false);
    });
  }
  /** Le pide a la app que se actualice. Con «ajuste», la app abre primero el permiso de instalar y sigue al volver. */
  function pedir(ajuste) {
    escuchar();
    if (ajuste) guardar(CLAVE_SEGUIR, Date.now());
    poner(ajuste ? { paso: 'esperando' } : { paso: 'descargando', porcentaje: -1 });
    Promise.resolve().then(function () { return P.actualizar(); }).then(function () {
      guardar(CLAVE_SEGUIR, null);
      if (estado.paso === 'esperando') poner({ paso: 'descargando', porcentaje: -1 });
    }, function (e) {
      if (e && e.code === 'OCUPADO') return;                               // ya estaba en eso: el avance llega por el evento
      guardar(CLAVE_SEGUIR, null);
      poner({ paso: 'error', mensaje: (e && e.message) || 'No se pudo actualizar la app.' });
    });
  }
  function enCurso() { return estado.paso === 'descargando' || estado.paso === 'verificando' || estado.paso === 'instalando'; }
  /** Cambia el estado y lo pinta. Mientras hay algo en curso, si la app deja de dar noticias se puede intentar otra vez. */
  function poner(e) {
    estado = e;
    clearTimeout(tEspera);
    if (enCurso()) tEspera = setTimeout(function () {
      if (enCurso()) poner({ paso: 'error', mensaje: 'La actualización no terminó. Inténtalo otra vez o descárgala con el navegador.' });
    }, SIN_NOTICIAS);
    pintar();
  }
  /** El avance que manda la app mientras descarga e instala. */
  function escuchar() {
    if (oyendo || typeof P.addListener !== 'function') return;
    oyendo = true;
    P.addListener('actualizacion', function (d) {
      d = d || {};
      guardar(CLAVE_SEGUIR, null);
      if (d.estado === 'al_dia') { pub = null; buscada = false; abierto = false; poner({ paso: 'reposo' }); avisar('Ya tienes la versión más nueva de la app.'); return; }
      if (d.estado === 'error') { poner({ paso: 'error', mensaje: d.mensaje }); return; }
      if (d.estado === 'descargando' || d.estado === 'verificando' || d.estado === 'instalando') poner({ paso: d.estado, porcentaje: d.porcentaje });
    });
  }

  /* ── La lectura continua espera a que se decida la actualización (la cámara taparía el aviso) ── */
  function soltarEspera() { var e = esperan; esperan = []; e.forEach(function (f) { f(); }); }
  function antesDeLeer() {
    return new Promise(function (seguir) {
      var ya = false, reloj = 0, listo = function () { if (!ya) { ya = true; clearInterval(reloj); seguir(); } };
      var t = setTimeout(listo, 4000);                                       // sin señal o lento: la lectura no se detiene
      revisar(false).then(function () {
        if (ya) return;
        clearTimeout(t);
        if (!ofreciendo()) { listo(); return; }
        esperan.push(listo);
        // Si nadie decide en un minuto, el equipo vuelve a leer solo (el aviso queda arriba y en el panel de cada lectura)
        // y por 8 horas ya no espera cada vez que se abre la cámara
        reloj = setInterval(function () {
          if (estado.paso !== 'reposo' && estado.paso !== 'error') return;
          if (estado.paso === 'reposo') guardar(CLAVE_DESPUES, { v: nueva(), t: Date.now() });
          listo();
        }, ESPERA_LEER);
      }, listo);
    });
  }

  function arrancar() {
    escuchar();
    revisar(false).then(function () {
      // Android 11 cierra la app al darle el permiso de instalar: al abrirla otra vez, sigue con lo que se pidió
      var pedido = +leer(CLAVE_SEGUIR) || 0;
      if (!pedido) return;
      guardar(CLAVE_SEGUIR, null);
      if (Date.now() - pedido < MIN_PERMISO * 60000 && app && app.actualiza && app.instala !== false && estado.paso === 'reposo') { buscada = true; if (nueva()) pedir(false); }
    });
    setTimeout(function () { if (estado.paso === 'reposo') revisar(false); }, 8000);   // ya con las reglas del lector que baja la página
    setInterval(function () { if (estado.paso === 'reposo' || estado.paso === 'error') revisar(false); }, CADA);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Date.now() - ultima > 60000 && (estado.paso === 'reposo' || estado.paso === 'error')) revisar(false);
    });
  }
  window.CA_APP = { revisar: revisar, pendiente: pendiente, antesDeLeer: antesDeLeer };
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
})();
