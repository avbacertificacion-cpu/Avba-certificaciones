/* ══════════════════════════════════════════════════════════════
   AVBA — Service worker del sitio (PWA instalable y uso sin señal)

   Antes sólo guardaba login.html: sin señal, recargar cualquier pantalla
   (inspector.html, por ejemplo) recibía login.html en su lugar, sin sus
   JS ni CSS, y el login borraba la sesión al cargar. El inspector en obra
   quedaba fuera hasta tener señal, aunque su borrador y su cola seguían
   guardados en el teléfono.

   Ahora cada pantalla, JS, CSS e imagen del propio sitio se guarda en el
   equipo cada vez que llega de la red, y sin señal se sirve esa copia:
     · RED PRIMERO siempre: con señal llega lo recién publicado (nunca se
       sirve código viejo después de un despliegue); la copia de una
       pantalla se usa sin señal o si la red no contesta en ESPERA_RED; la
       de un JS, CSS o imagen, sólo si la red falla o si su pantalla salió
       de la copia (así una carga no mezcla versiones).
     · Nunca la API, ni ningún .php (descargas con ticket, QR, mapas), ni
       uploads/ (documentos y fotos de clientes: datos personales que no
       deben quedarse en el equipo).
     · Una pantalla que nunca se abrió en este equipo, sin señal, recibe
       login.html como respaldo; login.html se da cuenta (su dirección no
       es la del login) y avisa «sin conexión» SIN borrar la sesión.

   Al cambiar esta lógica, subir CACHE_NAME: la activación borra las copias
   de la versión anterior.
   ══════════════════════════════════════════════════════════════ */
const CACHE_NAME = "avba-app-v4";

// Relativas a este archivo: así funciona también si el sitio vive en una carpeta.
const urlsToCache = [
  "login.html",
  "manifest.json",
  "icon-192.png",
  "icon-512.png",
  // Lo que usa el login: sin señal, el respaldo de cualquier pantalla se ve completo.
  "css/movil.css",
  "js/movil.js",
  "js/destinos.js",
  "js/acceso-dispositivo.js",
  "assets/logos/avba.png",
  // La capa de diseño común (la enlazan todas las pantallas), sus dos fuentes
  // (un archivo variable cada una), el logo del encabezado y los íconos que
  // usa el login. Los demás íconos se guardan solos la primera vez que una
  // pantalla los pide. Agregar archivos aquí no cambia la lógica: no hace
  // falta subir CACHE_NAME (al cambiar este archivo el navegador vuelve a
  // instalarlo y guarda los nuevos en la misma copia).
  "css/avba-ui.css",
  "assets/fonts/inter-400-latin.woff2",
  "assets/fonts/montserrat-700-latin.woff2",
  "assets/logos/avba_icono.png",
  "assets/iconos/user.svg",
  "assets/iconos/lock.svg",
  "assets/iconos/eye.svg",
  "assets/iconos/eye-off.svg",
  "assets/iconos/log-in.svg",
  "assets/iconos/fingerprint.svg",
  "assets/iconos/scan-face.svg",
  "assets/iconos/circle-alert.svg",
  "assets/iconos/wifi-off.svg",
  "assets/iconos/wrench.svg",
  "assets/iconos/info.svg",
  "assets/iconos/x.svg",
  // Del login rediseñado: el enlace a Herramientas en teléfono, el panel de
  // marca en computadora y el aviso de éxito de «Entra más rápido».
  "assets/iconos/chevron-right.svg",
  "assets/iconos/clipboard-check.svg",
  "assets/iconos/qr-code.svg",
  "assets/iconos/badge-check.svg",
  "assets/iconos/circle-check.svg"
];
const LOGIN = new URL("login.html", self.location).href;

// Milisegundos que se espera a la red antes de usar la copia guardada (si hay)
const ESPERA_RED = 8000;

// Instalar: precachear de forma tolerante (un archivo faltante no rompe la instalación)
self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(urlsToCache.map(url =>
        cache.add(new URL(url, self.location).href).catch(() => null)
      ))
    )
  );
});

// Activar: borrar cachés viejos (p. ej. avba-app-v3)
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

/* ¿Se guarda copia de esta dirección? Sólo archivos estáticos del propio sitio. */
function seGuarda(url) {
  if (url.origin !== self.location.origin) return false;
  const ruta = url.pathname;
  if (/\/api\//i.test(ruta) || /\.php$/i.test(ruta) || /\/uploads\//i.test(ruta)) return false;
  if (ruta.endsWith("/")) return true;                       // índice de una carpeta
  return /\.(html?|js|css|png|jpe?g|svg|webp|gif|ico|woff2?|ttf|json)$/i.test(ruta);
}

/* Cabeceras para una pantalla guardada que se entrega con su marca: las de la
   copia, para que conserve las de seguridad que puso el servidor
   (Content-Security-Policy, X-Frame-Options… de .htaccess); antes se rearmaba
   sólo con Content-Type y la copia salía sin ellas. Sin el largo ni la
   compresión: el texto ya viene descomprimido y la marca lo alarga. */
function cabecerasDeCopia(r) {
  const h = new Headers(r.headers);
  h.delete("Content-Length");
  h.delete("Content-Encoding");
  if (!h.get("Content-Type")) h.set("Content-Type", "text/html; charset=utf-8");
  return h;
}

/* Sin señal y sin copia de la pantalla pedida: el login, con una marca
   (__AVBA_RESPALDO_SW__) para que avise «sin conexión» sin borrar la sesión,
   o, si tampoco está guardado, un aviso mínimo. */
function respaldoPantalla() {
  return caches.match(LOGIN).then(r => r ? r.text().then(t => new Response(
    t.replace(/<head([^>]*)>/i, '<head$1><script>window.__AVBA_RESPALDO_SW__ = true;</script>'),
    { status: 200, headers: cabecerasDeCopia(r) }
  )) : new Response(
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión | AVBA</title></head>' +
    '<body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:32px 20px;color:#1a1a2e;max-width:520px;margin:0 auto">' +
    '<h1 style="font-size:20px;margin:0 0 10px">Sin conexión</h1>' +
    '<p style="line-height:1.5">Esta pantalla todavía no está guardada en este equipo. Tu sesión sigue abierta: ' +
    'vuelve a intentarlo cuando tengas señal.</p>' +
    '<button type="button" onclick="location.reload()" style="padding:10px 18px;font-size:15px;border-radius:8px;' +
    'border:0;background:#0B2545;color:#fff">Reintentar</button></body></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  ));
}

/* Pantalla servida desde la copia guardada (sin señal o red sin internet,
   aunque el teléfono diga que hay conexión): se le marca con
   __AVBA_DESDE_CACHE__ para que el login no borre la sesión al abrir. */
function marcarDesdeCache(r) {
  if (!/text\/html/i.test(r.headers.get("Content-Type") || "")) return Promise.resolve(r);
  return r.text().then(t => new Response(
    t.replace(/<head([^>]*)>/i, '<head$1><script>window.__AVBA_DESDE_CACHE__ = true;</script>'),
    { status: 200, headers: cabecerasDeCopia(r) }
  ), () => r);
}

/* Ventanas cuya pantalla se entregó desde la copia guardada (sin señal o red
   lenta). Sus JS, CSS e imágenes salen también de la copia: así una misma carga
   no junta una pantalla vieja con un js/movil.js recién publicado. Se recuerdan
   las últimas 100; si el navegador reinicia el service worker entre medias, sólo
   se pierde esa preferencia y los archivos se piden a la red como cualquier otro. */
const clientesDeCopia = new Set();
function recordarClienteDeCopia(id) {
  if (!id) return;
  clientesDeCopia.add(id);
  if (clientesDeCopia.size > 100) clientesDeCopia.delete(clientesDeCopia.values().next().value);
}

/* Pide a la red y guarda la copia. La copia se guarda por dirección sin la
   parte "?…" (login.html?volver=… y login.html son la misma pantalla), y sólo
   de respuestas completas y propias (200, sin redirección). guardar() puede
   decir que no en el último momento. */
function pedirYGuardar(req, clave, guardar) {
  return fetch(req).then(resp => {
    if (resp && resp.ok && resp.type === "basic" && !resp.redirected && (!guardar || guardar())) {
      const copia = resp.clone();
      caches.open(CACHE_NAME).then(c => c.put(clave, copia)).catch(() => {});
    }
    return resp;
  });
}

/* Pantallas: red primero, con copia de respaldo sin señal o si la red no
   contesta en ESPERA_RED. Cuando se entrega la copia, la ventana nueva
   (idVentana = resultingClientId) queda recordada para que sus archivos
   también salgan de la copia. La respuesta de la red que llega DESPUÉS de
   entregar la copia no se guarda: sus JS nuevos no se pidieron (la ventana
   usa los de la copia), y sin señal se juntaría esa pantalla nueva con los
   JS viejos guardados. Se guardará en la siguiente carga con señal. */
function pantallaRedPrimero(req, clave, idVentana) {
  let listo = false;
  const red = pedirYGuardar(req, clave, () => !listo);
  return new Promise(resolve => {
    const entregar = (r, deCopia) => {
      if (listo) return;
      listo = true;
      if (deCopia) recordarClienteDeCopia(idVentana);
      resolve(r);
    };
    const copiaGuardada = () => caches.match(clave).then(r => r ? marcarDesdeCache(r) : r);
    // Red lenta (una barra de señal): si hay copia, no se deja esperando.
    const t = setTimeout(() => {
      copiaGuardada().then(r => { if (r) entregar(r, true); }).catch(() => {});
    }, ESPERA_RED);
    red.then(resp => { clearTimeout(t); entregar(resp, false); }, () => {
      clearTimeout(t);
      if (listo) return;
      copiaGuardada()
        .then(r => r || respaldoPantalla())
        .then(r => entregar(r || Response.error(), !!r), () => entregar(Response.error(), false));
    });
  });
}

/* JS, CSS, imágenes…: NUNCA se cambia la red por la copia por tiempo (antes
   sí, a los ESPERA_RED: con señal mala, justo después de un despliegue, una
   pantalla nueva podía ejecutar un js/movil.js viejo, y por ejemplo abrir un
   enlace data-descarga sin ticket). La copia sólo se usa si la red falla, o si
   la pantalla que los pide se entregó desde la copia (misma versión). */
function archivoRedPrimero(req, clave, idVentana) {
  if (idVentana && clientesDeCopia.has(idVentana)) {
    return caches.match(clave)
      .then(r => r || pedirYGuardar(req, clave))
      .catch(() => Response.error());
  }
  return pedirYGuardar(req, clave).catch(() =>
    caches.match(clave).then(r => r || Response.error(), () => Response.error())
  );
}

self.addEventListener("fetch", event => {
  const req = event.request;

  // Solo manejar GET; nunca interferir con la API ni con peticiones POST
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (!seGuarda(url)) return;            // el navegador la atiende como siempre

  const clave = url.origin + url.pathname;
  event.respondWith(req.mode === "navigate"
    ? pantallaRedPrimero(req, clave, event.resultingClientId)
    : archivoRedPrimero(req, clave, event.clientId));
});
