/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — ¿de qué planta es esta página?

   Cada planta es una copia del mismo sistema en su propia carpeta del dominio, con su propia base de datos
   y sus propias cuentas (la carpeta dice cuál es; el servidor decide igual: api/Planta.php):
     gestion.avba.com.mx/controlaccesos/       → ATC (la primera; lee la credencial con la cámara: texto)
     gestion.avba.com.mx/controlaccesos-cdu/   → CDU (lee el QR de la credencial)
     gestion.avba.com.mx/controlaccesos-tmz/   → TMZ (Quantum Tamazunchale: lo de CDU, con su app «AVBA TMZ»)

   1) Datos del navegador separados por planta. Las dos comparten el dominio, así que el navegador les da el
      MISMO localStorage e IndexedDB (cuidado 1). Lo que una página guarda con el prefijo «ca_» se guarda en
      la otra planta con el suyo («ca_cdu_sesion», base IndexedDB «ca_cdu_accesos»): la sesión, la copia de la
      base, la cola sin señal y las fotos de CDU nunca se mezclan con las de ATC (ni se suben al servidor de
      la otra). ATC no cambia: sigue con «ca_», lo que ya tienen guardado sus teléfonos.
   2) La app de ATC («AVBA Control de Accesos») abre siempre ATC (su dirección está fija en la app). En una
      tableta que la usa en CDU, después de entrar con una cuenta de CDU, la app se queda en CDU: el equipo
      recuerda su planta (caeq_planta, sin «ca_» a propósito: lo leen las dos) y, al abrir, cada página de la
      otra planta se cambia sola a la de la suya. Sólo dentro de la app; en una computadora se abre la que se escriba.
   3) CDU tiene SU PROPIA app («AVBA CDU», mx.com.avba.controlaccesos.cdu; pedido del usuario: «La aplicación de CDU
      no tiene nada que ver con la de ATC, solo comparten funcionalidad… una actualización para CDU no tiene por qué
      afectar a ATC… en CDU estamos manejando códigos QR»). Se reconoce por su agente («AVBAPlanta/cdu», lo agrega su
      capacitor.config) y es SÓLO de CDU: una página de otra planta se cambia sola a la de CDU y nunca sale de ella
      (CA_PLANTA.app 'cdu'; la de ATC, 'atc'; en un navegador, ''). Se actualiza con sus propios archivos
      (descargas/avba-control-accesos-cdu.apk y .json) y su propia versión anunciada (appMinimaCdu).
   Va PRIMERO en cada página (en <head>, antes de cualquier otro programa).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  // Las plantas conocidas (con su lector y su app). Una planta nueva funciona aunque todavía no esté aquí (carpeta
  // «controlaccesos-<clave>», su nombre en mayúsculas: plantaDe); agregarla aquí le pone su lector y su app
  var PLANTAS = [
    { clave: '',    nombre: 'ATC', carpeta: 'controlaccesos',     lector: 'ocr', apk: 'avba-control-accesos',     appNombre: 'AVBA Control de Accesos' },
    { clave: 'cdu', nombre: 'CDU', carpeta: 'controlaccesos-cdu', lector: 'qr',  apk: 'avba-control-accesos-cdu', appNombre: 'AVBA CDU' },
    // TMZ (Quantum Tamazunchale, 21/12/2026): lo de CDU, con su propia app («AVBA TMZ», agente «AVBAPlanta/tmz»)
    { clave: 'tmz', nombre: 'TMZ', carpeta: 'controlaccesos-tmz', lector: 'qr',  apk: 'avba-control-accesos-tmz', appNombre: 'AVBA TMZ' }
  ];
  /** Los datos de una planta por su clave ('' o 'atc' = ATC), también de una que no está en la lista. */
  function plantaDe(c) {
    c = String(c || '').toLowerCase(); if (c === 'atc') c = '';
    var o = null;
    PLANTAS.forEach(function (x) { if (x.clave === c) o = x; });
    return o || (/^[a-z0-9]{1,20}$/.test(c) ? { clave: c, nombre: c.toUpperCase(), carpeta: 'controlaccesos-' + c, lector: 'ocr', apk: 'avba-control-accesos', appNombre: 'AVBA Control de Accesos' } : null);
  }
  var ruta = String(location.pathname || '');
  var m = /^(.*\/)(controlaccesos(?:-([a-z0-9]+))?)\/(.*)$/i.exec(ruta);
  var clave = m && m[3] ? m[3].toLowerCase() : '';
  var p = plantaDe(clave) || plantaDe('');

  /* 1) localStorage, sessionStorage e IndexedDB con el prefijo de la planta (sólo fuera de ATC) */
  var prefijo = p.clave ? 'ca_' + p.clave + '_' : 'ca_';
  // Las funciones de siempre, antes de cambiarlas: para guardar la sesión de OTRA planta (login.html, cuenta de otra planta)
  var crudo = null;
  try { var S0 = window.Storage && window.Storage.prototype; if (S0) crudo = { set: S0.__caSet || S0.setItem, get: S0.__caGet || S0.getItem, rem: S0.__caRem || S0.removeItem }; } catch (e) {}
  function mapa(k) {
    k = String(k);
    return p.clave && k.indexOf('ca_') === 0 && k.indexOf(prefijo) !== 0 ? prefijo + k.slice(3) : k;
  }
  if (p.clave) {
    try {
      var S = window.Storage && window.Storage.prototype;
      if (S && !S.__caPlanta) {
        var get = S.getItem, set = S.setItem, rem = S.removeItem;
        S.__caSet = set; S.__caGet = get; S.__caRem = rem;
        S.getItem = function (k) { return get.call(this, mapa(k)); };
        S.setItem = function (k, v) { return set.call(this, mapa(k), v); };
        S.removeItem = function (k) { return rem.call(this, mapa(k)); };
        S.__caPlanta = p.clave;
      }
      var F = window.IDBFactory && window.IDBFactory.prototype;
      if (F && !F.__caPlanta) {
        var abrir = F.open, borrar = F.deleteDatabase;
        F.open = function (n) { var a = Array.prototype.slice.call(arguments); a[0] = mapa(n); return abrir.apply(this, a); };
        F.deleteDatabase = function (n) { return borrar.call(this, mapa(n)); };
        F.__caPlanta = p.clave;
      }
    } catch (e) {}
  }

  /** La clave con la que guarda algo OTRA planta en el navegador («ca_sesion» → «ca_cdu_sesion»; en ATC, tal cual). */
  function claveDe(otra, k) {
    var pre = otra && otra !== 'atc' ? 'ca_' + otra + '_' : 'ca_';
    k = String(k);
    return k.indexOf('ca_') === 0 ? pre + k.slice(3) : k;
  }
  /** La misma página en otra planta ('' si esta página no está en la carpeta de una planta, como en las pruebas). */
  function urlDe(otra) {
    if (!m) return '';
    var o = plantaDe(otra);
    return o ? m[1] + o.carpeta + '/' + m[4] + (location.search || '') : '';
  }
  function enApp() {
    var C = window.Capacitor;
    try { return !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform()); } catch (e) { return false; }
  }
  var CLAVE_EQUIPO = 'caeq_planta';
  function plantaDelEquipo() { try { return localStorage.getItem(CLAVE_EQUIPO) || ''; } catch (e) { return ''; } }
  // 3) La app propia de una planta (la de CDU): su agente lo dice. Es sólo de esa planta
  var appPlanta = ((/\bAVBAPlanta\/([a-z0-9]+)/i.exec(navigator.userAgent || '') || [])[1] || '').toLowerCase();
  if (appPlanta === 'atc') appPlanta = '';
  if (appPlanta && (p.clave || 'atc') !== appPlanta) {
    var suyaApp = urlDe(appPlanta);
    if (suyaApp && suyaApp !== location.href) {
      location.replace(suyaApp);
      try { document.write('<plaintext style="display:none">'); } catch (e) {}
      return;
    }
  }

  /* 2) En la app de ATC, la tableta se queda en su planta (la de la última cuenta que entró en ella: login.html) */
  // ?cambiar=1: «Pasar esta tableta a la planta …», el enlace del menú de Administración AVBA: desde ahí la tableta es de esta planta
  var aqui = p.clave || 'atc', suya = plantaDelEquipo(), cambiando = /[?&]cambiar=1(&|$)/.test(location.search || '');
  if (enApp() && cambiando && !appPlanta) { try { localStorage.setItem(CLAVE_EQUIPO, aqui); } catch (e) {} suya = aqui; }
  if (enApp() && !appPlanta && suya && suya !== aqui && !cambiando) {
    var destino = urlDe(suya);
    if (destino && destino !== location.href) {
      location.replace(destino);
      // Que nada más de esta página corra (con la sesión vacía de esta planta, mandaría a su inicio de sesión y esa
      // navegación ganaría a la de arriba): lo que sigue de la página se vuelve texto que no se muestra
      try { document.write('<plaintext style="display:none">'); } catch (e) {}
      return;
    }
  }

  window.CA_PLANTA = {
    clave: p.clave,                     // '' = ATC
    nombre: p.nombre,                   // «ATC», «CDU»
    lector: p.lector,                   // 'ocr' (la credencial con texto) | 'qr'
    prefijo: prefijo,                   // el de sus datos en el navegador
    plantas: PLANTAS.map(function (x) { return { clave: x.clave || 'atc', nombre: x.nombre, url: urlDe(x.clave || 'atc') }; }),
    /** En qué app está esta página: 'cdu' la app propia de CDU (sólo CDU), 'atc' la de ATC (abre ATC; también puede quedarse en
        CDU), '' un navegador. */
    app: appPlanta || (enApp() ? 'atc' : ''),
    /** El nombre de la APK de la app de esta planta (sin «.apk»): la de CDU tiene la suya. */
    apk: p.apk || 'avba-control-accesos',
    /** El nombre de la app de esta planta, como sale en la tableta («AVBA Control de Accesos», «AVBA CDU»). */
    appNombre: p.appNombre || 'AVBA Control de Accesos',
    /** Al entrar con una cuenta (login): en la app de ATC, esta tableta queda de la planta de esa cuenta (ésta, u `otra`).
        La app propia de una planta no cambia de planta. */
    recordarEquipo: function (otra) { if (!enApp() || appPlanta) return; try { localStorage.setItem(CLAVE_EQUIPO, otra || aqui); } catch (e) {} },
    /** Guarda algo de OTRA planta con el prefijo de ella («ca_sesion» → «ca_cdu_sesion»; en ATC, tal cual). */
    guardarDe: function (otra, k, v) {
      try { (crudo ? crudo.set : localStorage.setItem).call(localStorage, claveDe(otra, k), v); } catch (e) {}
    },
    /** Lee (o quita) algo de OTRA planta: la sesión de la cuenta que ve varias plantas (el cliente; tablero.html, index.html). */
    leerDe: function (otra, k) {
      try { return (crudo ? crudo.get : localStorage.getItem).call(localStorage, claveDe(otra, k)); } catch (e) { return null; }
    },
    quitarDe: function (otra, k) {
      try { (crudo ? crudo.rem : localStorage.removeItem).call(localStorage, claveDe(otra, k)); } catch (e) {}
    },
    /** La carpeta de otra planta en este dominio («/controlaccesos-cdu/»), o '' si esta página no está en la carpeta de una planta. */
    baseDe: function (otra) {
      var o = plantaDe(otra);
      return o && m ? m[1] + o.carpeta + '/' : '';
    },
    /** Al salir, la cuenta que ve varias plantas cierra también su sesión en las otras (plantas: [{clave}] de su sesión). */
    salirDeLasOtras: function (plantas, k) {
      (plantas || []).forEach(function (x) {
        var s = null, base = window.CA_PLANTA.baseDe(x.clave);
        try { s = JSON.parse(window.CA_PLANTA.leerDe(x.clave, k) || 'null'); } catch (e) {}
        if (s && s.token && base) {
          try {
            fetch(base + 'api/index.php', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token },
                                            body: JSON.stringify({ action: 'LOGOUT', payload: {} }) }).catch(function () {});
          } catch (e) {}
        }
        window.CA_PLANTA.quitarDe(x.clave, k);
      });
    },
    enApp: enApp
  };

  /* El nombre de la planta en las pantallas: <span data-planta></span> (con data-planta="siempre" también en ATC) */
  function pintar() {
    if (!document.getElementById('estilo-planta')) {
      var st = document.createElement('style');
      st.id = 'estilo-planta';
      st.textContent = '.planta-nombre{display:inline-block;vertical-align:middle;font-size:.56em;font-weight:800;letter-spacing:.02em;' +
        'line-height:1.2;padding:3px 10px;margin-left:6px;border-radius:999px;background:#fff3cd;color:#6b4e00;border:1px solid #e6c65c}' +
        '.planta-nombre[hidden]{display:none}';
      (document.head || document.documentElement).appendChild(st);
    }
    var hay = document.querySelectorAll('[data-planta]');
    for (var i = 0; i < hay.length; i++) {
      var el = hay[i];
      el.textContent = p.clave || el.getAttribute('data-planta') === 'siempre' ? 'Planta ' + p.nombre : '';
      el.hidden = !el.textContent;
    }
    if (p.clave && document.title.indexOf(p.nombre) < 0) document.title = document.title + ' · ' + p.nombre;
    // Las apps (APK) se publican sólo en la carpeta de ATC: en otra planta, su enlace va a la de ATC y, si la planta tiene su
    // propia app (CDU), a la suya («Descargar la app» en CDU baja la app de CDU)
    if (p.clave && m) {
      var ls = document.querySelectorAll('a[href^="descargas/"]');
      for (var j = 0; j < ls.length; j++) {
        var h = ls[j].getAttribute('href').replace(/^descargas\/avba-control-accesos\.apk$/, 'descargas/' + (p.apk || 'avba-control-accesos') + '.apk');
        ls[j].setAttribute('href', m[1] + 'controlaccesos/' + h);
      }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar); else pintar();
})();
