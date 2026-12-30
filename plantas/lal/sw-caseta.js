/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la caseta abre sin internet (LAL, cuidado 9)

   La base del personal y la cola ya viven en el equipo, pero la PÁGINA no: si la tableta se reiniciaba o alguien la recargaba sin internet (un
   corte de luz suele llevarse las dos cosas), el navegador enseñaba su error y no se podía leer ningún QR. Este programa (un «service worker»: el
   navegador le pasa lo que piden las páginas de su carpeta) guarda una copia de accesos.html y de los archivos que esa página carga, y la entrega
   SÓLO cuando la red no contesta.

   Para que nunca se quede con una versión vieja:
     · Primero la red. La copia, sólo si la red falla, si el servidor contesta con un error suyo (500 o más), si la página tarda más de TOPE_MS o si no llega COMPLETA (la señal se cortó a media carga: antes la tableta
       se quedaba con media página, sin leer nada).
     · La copia es un juego completo de UNA versión: antes y después de bajarla se lee publicado.json (la huella de lo publicado). Si cambió, si está
       «en camino» o si falta un archivo, no se guarda y se queda la de antes; la de antes se borra hasta que la nueva quedó completa.
     · No se mezclan: la página que vino de la red recibe sus archivos de la red (si uno no llega, el de la copia, sólo si la copia es de esa misma versión), y la que salió de la copia, los de esa copia.
     · La página pide la copia al abrir, al volver la señal y cada 10 minutos (accesos.html: guardarPagina). La que abrió de la copia lo sabe
       (window.CA_COPIA) y se recarga sola en cuanto ve que hay otra versión (accesos.html: revisarVersion).
   No toca nada más: ni api/, ni descargar.php, ni las otras páginas, ni lo que lleve parámetros: todo eso va directo, como si no existiera.

   Convive con el del Sistema de Gestión (alcance «/», cuidado 1): el navegador le da a éste las páginas de su carpeta y al otro, las demás. Las
   copias (cachés) del dominio las ven todos: éste sólo abre y borra las suyas, las que empiezan con PREFIJO, y si alguien más se las borra, la
   página las vuelve a pedir. Sólo lo registra accesos.html con una cuenta de la caseta (ni la app, ni la vista previa, ni el área de pruebas).

   Para quitarlo de todos los equipos: publicar este archivo con sólo
     self.addEventListener('install', function () { self.skipWaiting(); });
     self.addEventListener('activate', function () { self.registration.unregister(); });
   ══════════════════════════════════════════════════════════════ */
'use strict';
var CARPETA = new URL('./', self.location.href).pathname, PAGINA = CARPETA + 'accesos.html';                       // «/controlaccesos-lal/»
var PLANTA = ((/controlaccesos-([a-z0-9]+)\/$/i.exec(CARPETA) || [])[1] || 'atc').toLowerCase(), PREFIJO = 'ca_' + PLANTA + '_caseta-';   // (el prefijo de la planta: cuidado 1)
var MARCA = CARPETA + 'sw-caseta.js?copia';        // en cada copia, qué versión es y qué trae. Se escribe al final: una copia sin ella quedó a medias y no se usa
var TOPE_MS = 4000;                                // lo que se espera a la red antes de abrir con la copia
var CUERPO_MS = 10000;                             // y, si ya contestó, a que llegue completa
var BAJAR_MS = 60000;                              // lo que se espera a cada archivo al guardar la copia
var SIN_RED_MS = 30000;                            // después de que la red no contestó, no se le vuelve a esperar por cada archivo
// Lo que la página pide después de abrir y no está escrito en ella: el lector de QR. La prueba caseta_sin_internet revisa que sea lo que hay en js/qr/
var DESPUES = ['js/qr/zxing-worker.js', 'js/qr/zxing-reader.js', 'js/qr/zxing_reader-3.1.6.wasm', 'js/qr/jsQR.min.js'];

var DE_COPIA = {};                                 // qué páginas abiertas salieron de una copia, y de cuál: {id de la página: nombre de la copia}
var DE_RED = {};                                   // las que vinieron de la red: {id: promesa del nombre de la copia, si es de esa misma versión}
var sinRedHasta = 0, guardando = null, copiaHasta = 0;      // copiaHasta: la página pidió abrirse con la copia (accesos.html: abrirOtra)

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

/* ── Lo que pide la página ── */
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin || u.pathname.indexOf(CARPETA) !== 0) return;
  if (r.mode === 'navigate') {
    if (u.pathname === PAGINA && !/[?&](token|llave|k)=/i.test(u.search)) e.respondWith(abrirPagina(e));
    return;
  }
  var f = u.pathname.slice(CARPETA.length);
  if (u.search || !/^(js|css|assets)\//.test(f)) return;
  // (un navegador que no dice el id de la página que se está abriendo la anota sin id: vale para lo que pide accesos.html)
  var de = DE_COPIA[e.clientId] || (r.referrer && new URL(r.referrer).pathname === PAGINA ? DE_COPIA[''] : '');
  if (de) e.respondWith(enCopia(de, u.pathname).then(function (x) { return x || fetch(r); }));
  else if (DESPUES.indexOf(f) >= 0) e.respondWith(redOCopia(r, u.pathname));      // (el lector de QR corre en su propio hilo: no se sabe de qué página es)
  else if (DE_RED[e.clientId]) e.respondWith(programaDeRed(r, u.pathname, DE_RED[e.clientId]));
});

/** La red, o null si falla o tarda más del tope */
function conTope(p, ms) {
  p.catch(function () {});
  return Promise.race([p, new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]).catch(function () { return null; });
}
function abrirPagina(e) {
  var id = e.resultingClientId || '';
  if (Date.now() < copiaHasta) { copiaHasta = 0; return deLaCopia(id).then(function (x) { return x || fetch(e.request); }); }
  var red = fetch(e.request);
  return conTope(red, TOPE_MS).then(function (r) {
    if (!r || r.status >= 500) return null;
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return { r: r };      // (manda a otra parte, o no existe: lo que diga el sitio)
    return conTope(r.clone().text(), CUERPO_MS).then(function (t) { return t && /<\/html>\s*$/i.test(t) ? { r: r, t: t } : null; });
  }).then(function (x) {
    if (x) { delete DE_COPIA['']; if (x.t) DE_RED[id] = mismaVersion(x.t); return x.r; }
    return deLaCopia(id).then(function (c) { return c || red; });      // (sin copia: lo que diga la red, como siempre)
  });
}
function deLaCopia(id) { return laCopia().then(function (c) { return c ? paginaDeCopia(c, id) : null; }).catch(function () { return null; }); }
/** El nombre de la copia si guarda esta misma página, letra por letra; si no, '' */
function mismaVersion(texto) {
  return laCopia().then(function (c) { return c ? enCopia(c.nombre, PAGINA).then(function (r) { return r ? r.text() : ''; }).then(function (t) { return t === texto ? c.nombre : ''; }) : ''; }).catch(function () { return ''; });
}
/** Un programa de una página que vino de la red. Si no llega completo, el de la copia, sólo si es de esa versión: con uno solo que faltara la caseta abría a medias */
function programaDeRed(r, ruta, misma) {
  var red = fetch(r);
  return conTope(red, CUERPO_MS).then(function (x) {
    if (!x || x.status >= 500) return null;
    return conTope(x.clone().arrayBuffer(), CUERPO_MS).then(function (b) { return b ? x : null; });
  }).then(function (x) {
    return x || misma.then(function (n) { return n ? enCopia(n, ruta) : null; }).catch(function () { return null; }).then(function (y) { return y || red; });
  });
}
/** La página de la copia, con window.CA_COPIA: así sabe de qué versión es (accesos.html: revisarVersion) */
function paginaDeCopia(c, id) {
  return enCopia(c.nombre, PAGINA).then(function (r) {
    if (!r) return null;
    return r.text().then(function (t) {
      var h = new Headers(r.headers);
      ['etag', 'last-modified'].forEach(function (k) { h.delete(k); });       // (lleva un renglón más que la del sitio: no es la misma)
      DE_COPIA[id] = c.nombre;
      sinRedHasta = Date.now() + SIN_RED_MS;
      var dato = JSON.stringify({ huella: c.huella, fecha: c.fecha }).replace(/</g, '\\u003c');
      return new Response(t.replace(/<head>/i, function (x) { return x + '<script>window.CA_COPIA=' + dato + '</script>'; }), { status: 200, headers: h });
    });
  });
}
function redOCopia(r, ruta) {
  var copia = function () { return laCopia().then(function (c) { return c ? enCopia(c.nombre, ruta) : null; }).catch(function () { return null; }); };
  if (Date.now() < sinRedHasta) return copia().then(function (x) { return x || fetch(r); });
  var red = fetch(r);
  return conTope(red, TOPE_MS).then(function (x) {
    if (x && x.status < 500) return x;
    sinRedHasta = Date.now() + SIN_RED_MS;
    return copia().then(function (y) { return y || red; });
  });
}

/* ── La copia ── */
function enCopia(nombre, ruta) { return caches.open(nombre).then(function (c) { return c.match(ruta); }); }
function misCopias() { return caches.keys().then(function (l) { return l.filter(function (n) { return n.indexOf(PREFIJO) === 0; }); }); }
/** La copia completa más nueva: {nombre, huella, fecha, archivos} o null */
function laCopia() {
  return misCopias().then(function (l) {
    return Promise.all(l.map(function (n) { return enCopia(n, MARCA).then(function (r) { return r ? r.json() : null; }).then(function (m) { return m ? Object.assign(m, { nombre: n }) : null; }).catch(function () { return null; }); }));
  }).then(function (l) { return l.filter(Boolean).sort(function (a, b) { return b.t - a.t; })[0] || null; });
}
/** La huella de lo publicado: '' si el sitio no la tiene; null si no contestó o se está publicando en este momento */
function version() {
  return fetch(CARPETA + 'publicado.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
    if (r.status === 404) return '';
    return r.ok ? r.json().then(function (p) { var h = String((p && p.huella) || ''); return /^[A-Za-z0-9._-]{6,80}$/.test(h) ? h : null; }) : null;
  }).catch(function () { return null; });
}
/** Un archivo de la planta, preguntando siempre si cambió. Una red que pide aceptar condiciones contesta su página a todo: por eso se revisa el tipo */
function pedir(f, esPagina) {
  var c = self.AbortController ? new AbortController() : null, t = setTimeout(function () { if (c) c.abort(); }, BAJAR_MS);
  return fetch(CARPETA + f, { cache: 'no-cache', credentials: 'same-origin', signal: c ? c.signal : undefined }).then(function (r) {
    var html = /html/i.test(r.headers.get('content-type') || '');
    if (!r.ok || r.redirected || html !== !!esPagina) throw new Error(f + ': el sitio no lo entregó (' + r.status + ')');
    return r.arrayBuffer().then(function (b) {
      var h = new Headers(r.headers);              // (los de siempre, con su política de seguridad; menos los del viaje: aquí el archivo ya viene descomprimido)
      ['content-encoding', 'content-length', 'transfer-encoding', 'vary'].forEach(function (k) { h.delete(k); });
      clearTimeout(t); return { f: f, b: b, h: h };
    });
  }).catch(function (x) { clearTimeout(t); throw x; });
}
/** Los archivos de la planta que la página trae escritos: sus programas, su hoja de estilos y su logo */
function archivosDe(html) {
  var l = {}, re = /<(?:script|link)\b[^>]*?\b(?:src|href)="((?:js|css|assets)\/[^"?#]+)"/g, m;
  while ((m = re.exec(html))) l[m[1]] = 1;
  return Object.keys(l);
}
function bajarCopia() {
  return Promise.all([version(), laCopia()]).then(function (x) {
    var v = x[0], hay = x[1];
    if (v === null || (hay && v && hay.huella === v)) return hay;
    return pedir('accesos.html', true).then(function (p) {
      var html = new TextDecoder('utf-8').decode(p.b), l = archivosDe(html);
      if (!/<\/html>\s*$/i.test(html) || html.indexOf('CA_ARRANQUE_OK') < 0 || l.indexOf('js/planta.js') < 0) throw new Error('la página no llegó completa');
      DESPUES.forEach(function (f) { if (l.indexOf(f) < 0) l.push(f); });
      return Promise.all(l.map(function (f) { return pedir(f, false); })).then(function (todo) {
        return version().then(function (v2) {
          if (v2 !== v) throw new Error('se publicó otra versión mientras se guardaba');
          var ahora = Date.now(), nombre = PREFIJO + (v || 'sin-huella') + '-' + ahora, marca = { huella: v, fecha: new Date(ahora).toISOString(), t: ahora, archivos: l };
          return caches.open(nombre).then(function (c) {
            return Promise.all([p].concat(todo).map(function (a) { return c.put(CARPETA + a.f, new Response(a.b, { status: 200, headers: a.h })); }))
              .then(function () { return c.put(MARCA, new Response(JSON.stringify(marca), { headers: { 'Content-Type': 'application/json' } })); });
          }).then(function () {
            return misCopias().then(function (n) { return Promise.all(n.filter(function (y) { return y !== nombre; }).map(function (y) { return caches.delete(y); })); });
          }, function (e) { return caches.delete(nombre).then(function () { throw e; }); }).then(function () { return Object.assign(marca, { nombre: nombre }); });
        });
      });
    });
  });
}
self.addEventListener('message', function (e) {
  if (e.data && e.data.que === 'abrir-copia') { copiaHasta = Date.now() + 15000; return; }      // la que sigue, con la copia: por la red ya quedó a medias dos veces
  if (!e.data || e.data.que !== 'guardar') return;
  guardando = guardando || bajarCopia().then(function (c) { guardando = null; return { copia: c ? { huella: c.huella, fecha: c.fecha, archivos: c.archivos.length } : null }; },
                                              function (x) { guardando = null; return { error: String((x && x.message) || x) }; });
  e.waitUntil(guardando.then(function (r) { if (e.ports && e.ports[0]) e.ports[0].postMessage(r); }));
});
