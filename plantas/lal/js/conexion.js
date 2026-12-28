/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — LO QUE UNE A LAS PLANTAS, en el inicio de sesión (login.html)

   ESTE ARCHIVO ES EL MISMO EN TODAS LAS PLANTAS (conexion/iguales.txt; el contrato, conexion/LEEME.md): se cambia en una y se copia a las
   demás con herramientas/conexion.mjs. Va después de js/planta.js (que dice de qué planta es la página y guarda lo de cada una aparte).

   Cada planta tiene sus cuentas y su servidor. Dos cosas pasan de una a otra al iniciar sesión, siempre con el inicio de sesión de ESA
   planta (el usuario y la contraseña que se acaban de escribir; nunca se guardan):
     · la cuenta es de otra planta (OTRA_PLANTA): se entra ahí sola, sin preguntar. Pedido del usuario: «cada quien a su planta. Ellos no
       tienen por qué seleccionar una»;
     · la cuenta ve varias («Plantas que puede ver» en Cuentas; api/CuentasPlantas.php: el cliente, el personal de AVBA, el administrador
       de la planta y Administración AVBA): se abre también su sesión en las otras, y desde su menú o su tablero cambia de una a otra.

   window.CA_CONEXION:
     sesionDe(s)                       lo que se guarda de una sesión (ca_sesion)
     abrirEnLasOtras(plantas, datos, avisar)   → promesa: ya se abrieron (o no contestaron: al abrir esa planta pedirá entrar)
     entrarEnOtraPlanta(r, datos, { avisar, fallo(mensaje, segundosDeEspera), destino(rol, sesion) })
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var P = window.CA_PLANTA, CLAVE = window.CA_SESION || 'ca_sesion';
  function sinConexion() { return navigator.onLine === false ? 'Sin conexión a internet.' : ''; }

  /** El inicio de sesión de una planta, por su carpeta («/controlaccesos-cdu/»). `ms`: a los cuántos ya no se espera. */
  function pedirEntrada(base, datos, ms) {
    var ctl = ms && window.AbortController ? new AbortController() : null, t = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0;
    return fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl ? ctl.signal : undefined,
                                           body: JSON.stringify({ action: 'LOGIN', payload: datos }) })
      .then(function (r) { return r.json().catch(function () { throw new Error('El servidor no respondió bien (' + r.status + ').'); }); })
      .then(function (s) { clearTimeout(t); return s; }, function (e) { clearTimeout(t); throw e; });
  }

  /* Lo que se guarda de una sesión es lo que contestó el servidor de SU planta, completo: una planta puede mandar algo que ésta no conoce */
  function sesionDe(s) {
    var o = { turno: '', modo: '', llave_envio: '', base_local: false, plantas: [] };
    Object.keys(s || {}).forEach(function (k) { if (k !== 'status' && k !== 'message' && s[k] !== null && s[k] !== undefined) o[k] = s[k]; });
    return JSON.stringify(o);
  }

  /* Sólo en un navegador: la app es de una planta */
  function abrirEnLasOtras(plantas, datos, avisar) {
    if (!plantas || !plantas.length || !datos || !P || P.app) return Promise.resolve();
    // (el servidor ya no incluye la planta donde se acaba de entrar.) Si en este navegador hay otra persona en esa planta —el guardia, con su
    // caseta abierta en otra pestaña—, la suya no se toca: sus registros saldrían a nombre de ésta. Al ir a esa planta se le pregunta (cambiarA)
    var otras = plantas.filter(function (x) { return P.baseDe(x.clave) && !P.deOtraPersona(x.clave, datos.usuario, CLAVE); });
    if (!otras.length) return Promise.resolve();
    if (avisar) avisar(otras.length > 2 ? 'Entrando también a tus otras plantas…' : 'Entrando también a la planta ' + otras.map(function (x) { return x.nombre; }).join(' y ') + '…');
    return Promise.all(otras.map(function (x) {
      return pedirEntrada(P.baseDe(x.clave), datos, 8000)
        .then(function (s) { if (s && s.status === 'success' && s.token) P.guardarDe(x.clave, CLAVE, sesionDe(s)); })
        .catch(function () {});
    }));
  }

  /* A qué página va cada perfil lo sabe SU planta (su js/destinos.js: puede tener perfiles que ésta no conoce); si no se puede leer, el de aquí */
  function destinosDe(base) {
    return new Promise(function (listo) {
      var s = document.createElement('script');
      s.src = base + 'js/destinos.js'; s.onload = s.onerror = listo; setTimeout(listo, 4000);
      document.head.appendChild(s);
    });
  }

  /* La sesión se guarda con el prefijo de esa planta y, en la app de ATC, la tableta queda de esa planta (al abrirla, va directo a la suya).
     Sirve también para una planta que esta página todavía no conoce por su nombre: su carpeta es controlaccesos-<clave>. */
  function entrarEnOtraPlanta(r, datos, o) {
    var base = P ? P.baseDe(r.planta) : '', nombre = r.planta_nombre || String(r.planta || '').toUpperCase();
    if (!base) { o.fallo((r.message || 'Tu cuenta es de otra planta.') + ' Entra desde la dirección de esa planta.'); return; }
    // La app propia de una planta (la de CDU) es sólo de esa planta: una cuenta de otra no entra aquí
    if (P.app && P.app !== 'atc' && r.planta !== P.app) {
      o.fallo('Tu cuenta es de la planta ' + nombre + '. Esta app es sólo de la planta ' + P.nombre + ': aquí sólo entran sus cuentas. ' +
              'Para la planta ' + nombre + ' usa su app (' + (r.planta === 'atc' ? '«AVBA Control de Accesos»)' : '«AVBA ' + nombre + '»), si ya la tiene, o el navegador: ' + location.host + base) + '.');
      return;
    }
    if (!P.cambiarA(r.planta, CLAVE, { usuario: datos.usuario, planta: nombre })) {
      o.fallo('No se entró: en este navegador la planta ' + nombre + ' sigue abierta con la cuenta de otra persona.'); return;
    }
    if (o.avisar) o.avisar('Entrando a la planta ' + nombre + '…');
    pedirEntrada(base, datos, 0).then(function (s) {
      if (!s || s.status !== 'success') { o.fallo((s && s.message) || 'No se pudo entrar.', s && s.espera); return; }
      P.guardarDe(r.planta, CLAVE, sesionDe(s));
      P.recordarEquipo(r.planta);
      datos.usuario = s.usuario || datos.usuario;          // como está escrito en su cuenta
      return Promise.all([abrirEnLasOtras(s.plantas, datos, o.avisar), destinosDe(base)]).then(function () {
        // Si esa planta tiene la base local (su servidor lo dice: base_local), se baja en su primera página: ?base=1 (js/base-local.js)
        location.replace(base + o.destino(s.rol, s) + (s.base_local && window.CA_BASE && CA_BASE.necesita(s.rol) ? '?base=1' : ''));
      });
    }).catch(function (e) { o.fallo(sinConexion() || (e && e.message) || 'No se pudo conectar con el servidor.'); });
  }

  window.CA_CONEXION = { sesionDe: sesionDe, abrirEnLasOtras: abrirEnLasOtras, entrarEnOtraPlanta: entrarEnOtraPlanta };
})();
