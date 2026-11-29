/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la app avisa cuando hay una versión nueva y se actualiza con un botón

   Sólo hace algo DENTRO de la app (Capacitor con el plugin LectorTarjeta); en un navegador no pinta nada.
   Las pantallas no van dentro de la app (se abren del sitio), así que casi todos los cambios llegan solos;
   la app sólo cambia cuando cambia el lector de la credencial (la cámara). Para esos casos:

   PUBLICADA y ANUNCIADA no son lo mismo. Cada compilación de la app se publica en el sitio junto con
   descargas/avba-control-accesos.json ({ version, bytes, sha256, firma, fecha }), pero la franja amarilla
   (#app-nueva, arriba de la página) sólo sale sola cuando la versión instalada es menor que la ANUNCIADA:
   la regla appMinima del lector (api/accesos-tarjeta.json; llega a este teléfono en ca_tarjeta_reglas), que
   se sube a mano después de probar la versión en un teléfono. Así una compilación sin probar no le sale a
   todo el personal a media jornada. Abajo de la página (#app-version) queda «App versión N · Buscar
   actualización», el botón manual: ése sí ofrece la última publicada (con él se prueba una versión nueva).
   Nunca se ofrece una versión que no esté publicada; si el .json no se pudo leer, vale sólo la regla.

   La franja:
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
   está usando. Se revisa al abrir, al volver a la app y cada media hora.

   window.CA_APP: revisar(aMano) y antesDeLeer() (una promesa: la caseta la espera antes de abrir sola la
   lectura continua, porque la cámara taparía el aviso; se cumple en cuanto no hay nada que ofrecer, al
   tocar «Después» o, si nadie decide, al minuto: el equipo fijo siempre vuelve a leer solo).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LectorTarjeta;
  if (!P || typeof P.disponible !== 'function') return;

  var APK = new URL('descargas/avba-control-accesos.apk', location.href).href;
  var INFO = new URL('descargas/avba-control-accesos.json', location.href).href;
  var CADA = 30 * 60000, HORAS_DESPUES = 8, SIN_NOTICIAS = 2 * 60000, MIN_PERMISO = 10;
  var ESPERA_LEER = +window.CA_APP_ESPERA_LEER || 60000;                     // (las pruebas lo acortan)
  var CLAVE_DESPUES = 'ca_app_despues', CLAVE_SEGUIR = 'ca_app_actualizar', CLAVE_VERSION = 'ca_app_version';
  var app = null, pub = null, estado = { paso: 'reposo' }, buscada = false, franja = null, pie = null;
  var ultima = 0, oyendo = false, tAviso = 0, tEspera = 0, esperan = [];

  function leer(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function soloHex(t) { return String(t || '').replace(/[^0-9a-f]/gi, '').toUpperCase(); }
  function megas(b) { return b > 0 ? Math.max(1, Math.round(b / 1048576)) + ' MB' : ''; }

  /** La versión publicada: { version, bytes, sha256, firma, fecha } o null si no se pudo saber. */
  function publicada() {
    var corte = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (corte) corte.abort(); }, 8000);      // sin señal no se queda esperando
    return fetch(INFO + '?t=' + Date.now(), { cache: 'no-store', signal: corte ? corte.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && +j.version > 0 ? j : null; })
      .catch(function () { return null; })
      .then(function (j) { clearTimeout(t); return j; });
  }
  /** La versión anunciada: desde cuál trae el lector lo último (regla appMinima). */
  function anunciada() { return +((leer('ca_tarjeta_reglas') || {}).appMinima) || 0; }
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
  function pospuesta(n) {
    var d = leer(CLAVE_DESPUES);
    return !!d && d.v === n && Date.now() - d.t < HORAS_DESPUES * 3600e3;
  }
  /** ¿La franja ofrece actualizar ahora mismo (o ya se está en eso)? Sin poder saber qué hay publicado, no. */
  function ofreciendo() {
    var n = nueva();
    return estado.paso === 'reposo' ? n > 0 && !pospuesta(n) && !otraFirma() : true;
  }

  function revisar(aMano) {
    ultima = Date.now();
    return Promise.all([Promise.resolve().then(function () { return P.disponible(); }).catch(function () { return null; }), publicada()]).then(function (x) {
      if (x[0]) app = x[0];
      pub = x[1];
      if (aMano) { buscada = true; guardar(CLAVE_DESPUES, null); }   // «Buscar actualización» ofrece la última publicada y la que se dejó para después
      pintar();
      recienActualizada();
      if (aMano) avisar(nueva() ? '' : (!pub && navigator.onLine === false ? 'No se pudo revisar: sin conexión.' : 'Ya tienes la versión más nueva de la app.'));
    });
  }
  /** Al abrir la app ya actualizada: lo dice una vez. */
  function recienActualizada() {
    var v = app ? +app.version || 0 : 0; if (!v) return;
    var antes = +leer(CLAVE_VERSION) || 0;
    if (antes !== v) guardar(CLAVE_VERSION, v);
    if (antes && antes < v) avisar('✔ App actualizada a la versión ' + v + '.', 12000);
  }

  /* ── La franja ── */
  var ESTILO = 'margin:0;padding:12px 14px;background:#fff7e0;border-bottom:2px solid #e0a800;color:#3d2f00;font:600 14.5px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow-wrap:anywhere';
  var BTN = 'border:0;border-radius:10px;padding:11px 16px;font:800 15px system-ui,sans-serif;cursor:pointer;background:#0b3d75;color:#fff;min-height:44px';
  var BTN2 = 'border:1.5px solid #0b3d75;border-radius:10px;padding:10px 14px;font:700 14px system-ui,sans-serif;cursor:pointer;background:#fff;color:#0b3d75;min-height:44px';
  var LIGA = 'display:block;background:none;border:0;padding:8px 0 2px;margin-top:4px;color:#0b3d75;font:600 13px system-ui,sans-serif;text-decoration:underline;cursor:pointer';
  function ponerFranja() {
    if (!franja) {
      franja = document.createElement('div');
      franja.id = 'app-nueva'; franja.setAttribute('role', 'status'); franja.style.cssText = ESTILO;
      franja.addEventListener('click', alTocar);
      document.body.insertBefore(franja, document.body.firstChild);
    }
    return franja;
  }
  function quitarFranja() { if (franja) { franja.remove(); franja = null; } }
  function botones(h) { return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' + h + '</div>'; }
  function boton(a, t, principal) { return '<button type="button" data-a="' + a + '" style="' + (principal ? BTN : BTN2) + '">' + t + '</button>'; }
  function nota(t) { return '<div style="font-weight:500;font-size:13px;margin-top:6px">' + t + '</div>'; }
  var NO_SE_PIERDE = 'Lo guardado en este teléfono no se pierde.';

  function pintar() {
    pintarPie();
    var n = nueva(), paso = estado.paso;
    if (paso === 'reposo' && (!n || pospuesta(n))) { quitarFranja(); soltarEspera(); return; }
    var f = ponerFranja(), cual = n > 0 ? ' (versión ' + n + ')' : '', pesa = pub && megas(+pub.bytes) ? ' (' + megas(+pub.bytes) + '; mejor con Wi-Fi)' : '', h;
    if (paso === 'permiso') {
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
        nota('Avisa a Administración AVBA antes de desinstalar nada: al desinstalar se pierde lo que este teléfono tenga guardado sin enviar.');
    } else if (app && app.actualiza) {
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
    f.innerHTML = h;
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
    pie.firstChild.textContent = 'App AVBA Control de Accesos' + (+app.version ? ' · versión ' + (+app.version) : '');
  }
  function avisar(t, ms) {
    var e = document.getElementById('app-version-msg'); if (!e) return;
    e.textContent = t; clearTimeout(tAviso);
    if (t) tAviso = setTimeout(function () { e.textContent = ''; }, ms || 6000);
  }

  /* ── Los botones de la franja ── */
  function alTocar(ev) {
    var b = ev.target.closest('button[data-a]'); if (!b) return;
    var a = b.getAttribute('data-a');
    if (a === 'despues') { guardar(CLAVE_DESPUES, { v: nueva(), t: Date.now() }); guardar(CLAVE_SEGUIR, null); poner({ paso: 'reposo' }); soltarEspera(); return; }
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
      if (d.estado === 'al_dia') { pub = null; buscada = false; poner({ paso: 'reposo' }); avisar('Ya tienes la versión más nueva de la app.'); return; }
      if (d.estado === 'error') { poner({ paso: 'error', mensaje: d.mensaje }); return; }
      if (d.estado === 'descargando' || d.estado === 'verificando' || d.estado === 'instalando') poner({ paso: d.estado, porcentaje: d.porcentaje });
    });
  }

  /* ── La lectura continua espera a que se decida la actualización (la cámara taparía la franja) ── */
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
        // Si nadie decide en un minuto, el equipo vuelve a leer solo (la franja queda para cuando salgan de la cámara)
        reloj = setInterval(function () { if (estado.paso === 'reposo' || estado.paso === 'error') listo(); }, ESPERA_LEER);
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
  window.CA_APP = { revisar: revisar, antesDeLeer: antesDeLeer };
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
})();
