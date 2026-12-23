// «AVBA CDU» avisa cuando hay una versión nueva de la app y se actualiza con un botón (js/app-actualizar.js). La app se simula como la ve
// la página: su agente («AVBAPlanta/cdu») y su plugin (LectorTarjeta). Todo es de SU app: el archivo con la versión publicada y la APK
// (descargas/avba-control-accesos-cdu.json y .apk, en la carpeta de ATC, donde se publican todas) y la versión anunciada (la regla
// appMinimaCdu, que se le pregunta al servidor de CDU: APP_ANUNCIADA con app=cdu):
//  · en un navegador no pinta nada;
//  · el aviso es FIJO y discreto: una línea arriba (en la caseta, dentro de su encabezado fijo; en las demás pantallas, una
//    franja fija), que no se va con el scroll ni se quita con «Después» (sólo se regresa a una línea); sin nada que
//    actualizar, arriba quedan la versión y «Buscar actualización»;
//  · PUBLICADA no es ANUNCIADA: el aviso sale solo sólo si la versión instalada es menor que la anunciada; una tableta abierta se
//    entera sin recargar; una versión publicada sin anunciar sólo la ofrece «Buscar actualización»; nunca se ofrece más de lo publicado;
//  · «Actualizar ahora», avance (descargando, instalando), errores, «Después», y el permiso de instalar (se explica, se abre el ajuste
//    y, si Android cierra la app, sigue al abrirla);
//  · una app que no sabe actualizarse sola: «Descargar la versión nueva» (abre la APK en el navegador); otra firma: no ofrece instalar;
//  · la tableta sola (en «Siempre ENTRADA», o con la lectura continua que el guardia eligió): con una versión anunciada, la cámara de QR
//    espera a que se decida (o un minuto) y, ya abierta, la pantalla de cada lectura lo recuerda.
// La versión publicada y la anunciada se simulan (no dependen de la que haya); el instalador de Android sólo se prueba en un teléfono.
// La cámara que lee el QR se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const API = B + 'api/index.php';
// Las APK de todas las plantas se publican en la carpeta de ATC de ese mismo dominio
const DESCARGAS = new URL('../controlaccesos/descargas/', B).href;
const APK = DESCARGAS + 'avba-control-accesos-cdu.apk', INFO = DESCARGAS + 'avba-control-accesos-cdu.json';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const hasta = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 120)); } return false; };
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const SES = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', modo: '' };
const UA_APP = 'Mozilla/5.0 (Linux; Android 13; Tableta de prueba Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Safari/537.36 AVBAPlanta/cdu';
let REGLAS = {};                                             // las de la planta, como las tiene guardadas una tableta en uso

/* La cámara de la tableta, simulada: la persona (su cara, arriba) y, cuando lo enseña, el QR de su carnet a la altura del pecho */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, abiertas: 0 };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    const i = window.__cam.img;
    if (i) { const s = 280, cy = 930; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, cy - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, cy - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__cam.abiertas++; return lienzo.captureStream(15); };
}

// Un teléfono: «app» = lo que responde LectorTarjeta.disponible() (null: es un navegador); «publicada» = el JSON de la descarga
// (null: no existe); «anunciada» = la versión anunciada que responde el servidor (conf.anunciada: se puede cambiar a media prueba).
// o.modo «E»: la tableta que el guardia dejó en «Siempre ENTRADA»; o.carril: la lectura continua que eligió con la tableta en «Normal».
async function telefono(b, app, publicada, o = {}) {
  const conf = { anunciada: o.anunciada === undefined ? 135 : o.anunciada };
  const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }, app ? { userAgent: UA_APP } : {}));
  await ctx.route(u => u.href.startsWith(INFO), r => publicada ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(publicada) }) : r.fulfill({ status: 404, body: 'no' }));
  await ctx.route(u => u.href.startsWith(API) && u.searchParams.get('action') === 'APP_ANUNCIADA' && u.searchParams.get('app') === 'cdu',
                  r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', app: 'cdu', version: conf.anunciada }) }));
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async r => {
    const resp = await r.fetch(); const j = await resp.json();
    if (j && j.reglas) j.reglas.appMinimaCdu = conf.anunciada;
    await r.fulfill({ response: resp, json: j });
  });
  await ctx.addInitScript(camara);
  await ctx.addInitScript(([ses, app, o, reglas]) => {
    if (!sessionStorage.getItem('ya')) {
      if (!o.sinSesion) localStorage.setItem('ca_cdu_sesion', JSON.stringify(o.ses || ses));
      sessionStorage.setItem('ya', '1');
      localStorage.setItem('ca_cdu_tarjeta_reglas', JSON.stringify(reglas));
      if (o.modo) localStorage.setItem('ca_cdu_accesos_modo_equipo', JSON.stringify(o.modo));
      if (o.carril) localStorage.setItem('ca_cdu_accesos_carril', JSON.stringify(o.carril));
      if (o.antes) localStorage.setItem('ca_cdu_app_version', String(o.antes));
      if (o.instala === false) localStorage.setItem('t_instala', '0');
    }
    if (o.esperaLeer) window.CA_APP_ESPERA_LEER = o.esperaLeer;
    if (!app) return;
    window.__ev = {}; window.__act = 0; window.__nativo = 0; window.__abiertos = [];
    window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
    const yo = () => Object.assign({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, app: 'cdu' }, app,
      app.actualiza ? { instala: localStorage.getItem('t_instala') !== '0' } : {});
    const nativo = r => () => { window.__nativo++; return Promise.resolve(r); };                 // (el lector de la app: en CDU lee la página)
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: Object.assign({
      disponible: () => Promise.resolve(yo()),
      abrir: x => { window.__abiertos.push(x.url); return Promise.resolve(); },
      addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
      leer: nativo({ cancelado: true }), continuo: nativo({ iniciado: true }), mostrar: nativo({}), detener: () => Promise.resolve(), base: () => Promise.resolve({}),
    }, app.actualiza ? { actualizar: () => {
      window.__act++;
      if (o.rechaza) return Promise.reject(Object.assign(new Error(o.rechaza), { code: o.codigo || 'SIN_PERMISO' }));
      if (!yo().instala) return new Promise(() => {});                       // se abrió el ajuste de Android: no contesta hasta volver
      return Promise.resolve({ iniciado: true });
    } } : {}) } };
  }, [SES, app, o, Object.assign({}, REGLAS, { appMinimaCdu: conf.anunciada })]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  p.pedidos = []; p.on('request', q => { if (/\/descargas\/|APP_ANUNCIADA/.test(q.url())) p.pedidos.push(q.url()); });
  await p.goto(B + (o.pagina || 'accesos.html'));
  await lista(p, app);
  return { ctx, p, conf };
}
/** La página ya preguntó por la versión (al contestarle pinta de una vez el renglón de abajo y el aviso de arriba); en un navegador no pinta nada */
const lista = (p, app) => app ? p.waitForSelector('#app-version', { state: 'attached', timeout: 15000 }).then(() => p.waitForTimeout(250)) : p.waitForTimeout(2000);
const txt = async (p, sel) => (await p.locator(sel).count()) ? (await p.textContent(sel)).replace(/\s+/g, ' ').trim() : null;
const btns = async p => (await p.locator('#app-nueva button').allTextContents()).join('|');
/** La cámara de QR de la página se abre sola (la tableta sola): su título, o '' si no se abrió en ese tiempo */
const camaraSola = p => p.waitForSelector('#lqr:not([hidden])', { timeout: 12000 }).then(() => p.textContent('#lqr .lqr-tit'), () => '');
/** Alguien enseña su QR a la tableta sola: los renglones de la pantalla de su lectura */
async function leerEnLaTableta(p, qr, nombre) {
  await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
  await p.evaluate(u => window.__qr(u), svgQR(qr));
  const h = await p.waitForFunction(n => {
    const x = document.querySelector('#lqr .lqr-panel');
    return !!x && !x.hidden && /REGISTRADA/.test(x.textContent) && x.textContent.includes(n) && [...x.querySelectorAll('.lqr-p-lin li')].map(li => li.textContent);
  }, nombre, { timeout: 12000 }).catch(() => null);
  await p.evaluate(() => window.__qr(null));
  return h ? h.jsonValue() : null;
}
const NUEVA = { version: 135, bytes: 33554432, sha256: 'ab'.repeat(32), firma: 'AA:BB:CC:DD', fecha: '2026-12-20T12:00:00Z' };
const APP = { version: 130, actualiza: true, firma: 'AABBCCDD' };

(async () => {
  const b = await chromium.launch();
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Ana Sofia Ruiz Paez', empresa: 'Andamios del Norte' });
  REGLAS = (await (await fetch(API + '?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json()).reglas || {};

  // La versión anunciada de la app de CDU, del servidor de CDU (de aquí en adelante, simulada)
  const anun = await (await fetch(API + '?action=APP_ANUNCIADA&app=cdu')).json();
  ok('appMinimaCdu' in REGLAS && anun.status === 'success' && anun.app === 'cdu' && anun.version === REGLAS.appMinimaCdu,
     'el servidor de CDU contesta, sin sesión, la versión anunciada de su app: la regla appMinimaCdu (' + anun.version + ')');

  // ── En un navegador (sin la app): nada ──
  let { ctx, p, conf } = await telefono(b, null, NUEVA);
  ok(await p.locator('#app-nueva').count() === 0 && await p.locator('#app-version').count() === 0 && await p.isHidden('#app-aviso'), 'en un navegador no hay aviso ni «Buscar actualización»');
  await ctx.close();

  // ── La app con una versión nueva publicada y anunciada ──
  ({ ctx, p } = await telefono(b, APP, NUEVA));
  let t = await txt(p, '#app-nueva');
  ok(t && /^⬆ Versión nueva de la app \(135\) Actualizar$/.test(t) && await btns(p) === 'Actualizar' && await p.evaluate(() => !!document.querySelector('header.barra #app-aviso #app-nueva')),
     'arriba, dentro del encabezado fijo de la caseta: una línea discreta con su botón «Actualizar» → ' + t);
  ok(p.pedidos.some(u => u.startsWith(INFO)) && p.pedidos.some(u => /APP_ANUNCIADA&app=cdu/.test(u)) && p.pedidos.every(u => u.startsWith(INFO) || /APP_ANUNCIADA&app=cdu/.test(u)),
     'pregunta sólo por SU app: la publicada en avba-control-accesos-cdu.json y la anunciada con APP_ANUNCIADA&app=cdu');
  await p.evaluate(() => { document.body.style.minHeight = '5000px'; window.scrollTo(0, 3000); }); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const r = document.getElementById('app-nueva').getBoundingClientRect(); return window.scrollY > 1000 && r.top >= 0 && r.bottom <= innerHeight; }),
     'es fija: al bajar por la página sigue a la vista');
  await p.evaluate(() => window.scrollTo(0, 0));
  ok(await p.evaluate(() => document.getElementById('app-nueva').getBoundingClientRect().height) < 60, 'y discreta: una sola línea (menos de 60 px de alto en el teléfono)');
  ok(/^App AVBA CDU · versión 130 · Buscar actualización/.test(await txt(p, '#app-version')), 'abajo: «' + await txt(p, '#app-version') + '» (su nombre y la versión instalada)');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await p.screenshot({ path: __dirname + '/app_aviso_linea.png' });
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(200);
  t = await txt(p, '#app-nueva');
  ok(/Hay una versión nueva de la app \(versión 135\)/.test(t) && /32 MB; mejor con Wi-Fi/.test(t) && /no se pierde/.test(t) && await btns(p) === 'Actualizar ahora|Después|o descárgala con el navegador',
     'al tocar «Actualizar» se abre: cuánto pesa, que no se pierde nada, «Actualizar ahora», «Después» y la salida por el navegador → ' + t);
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 1 && /Descargando la versión nueva…/.test(await txt(p, '#app-nueva')) && !/%/.test(await txt(p, '#app-nueva')), '«Actualizar ahora» llama al actualizador de la app y empieza la descarga (sin porcentaje hasta saberlo)');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'descargando', porcentaje: 45 })); await p.waitForTimeout(150);
  ok(/Descargando la versión nueva… 45 %/.test(await txt(p, '#app-nueva')) && await p.locator('#app-nueva button').count() === 0, 'el avance de la descarga (45 %), sin botones mientras tanto');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'instalando' })); await p.waitForTimeout(150);
  ok(/Android pregunta si quieres actualizar: toca «Actualizar»/.test(await txt(p, '#app-nueva')) && /ábrela otra vez/.test(await txt(p, '#app-nueva')), 'al instalar: qué tocar y que hay que abrir la app otra vez');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'error', mensaje: 'Se canceló la instalación.' })); await p.waitForTimeout(150);
  t = await txt(p, '#app-nueva');
  ok(/Se canceló la instalación\./.test(t) && await btns(p) === 'Intentar otra vez|Descargarla con el navegador|Después', 'si falla lo dice y deja reintentar o bajarla con el navegador → ' + t);
  await p.click('#app-nueva button[data-a="navegador"]'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.__abiertos)).join() === APK, 'la descarga con el navegador abre la APK de CDU (' + new URL(APK).pathname + ')');
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 2, '«Intentar otra vez» vuelve a llamar al actualizador');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'error', mensaje: 'Sin conexión.' })); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="despues"]'); await p.waitForTimeout(200);
  ok(/^⬆ Versión nueva de la app \(135\) Actualizar$/.test(await txt(p, '#app-nueva') || '') && await btns(p) === 'Actualizar', '«Después» la regresa a una línea: no se quita (es fija)');
  await p.reload(); await lista(p, true);
  ok(await btns(p) === 'Actualizar' && /\(135\)/.test(await txt(p, '#app-nueva') || ''), '…y al recargar sigue ahí');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── Publicada pero todavía no anunciada (130): no le sale a nadie; con «Buscar actualización» (arriba), sí ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { anunciada: 130 }));
  await p.waitForTimeout(8500);                                   // también después de la segunda revisión
  ok(await p.locator('#app-nueva').count() === 0 && /^App versión 130 · Buscar actualización$/.test(await txt(p, '#app-al-dia') || '') && await p.evaluate(() => !!document.querySelector('header.barra #app-al-dia')),
     'una versión publicada sin anunciar no pone el aviso; arriba, en el encabezado, quedan la versión y «Buscar actualización»');
  await p.click('#app-al-dia button'); await hasta(async () => !!(await txt(p, '#app-nueva')));
  ok(/Versión nueva de la app \(135\)/.test(await txt(p, '#app-nueva') || '') && await btns(p) === 'Actualizar', '…y ese botón sí la ofrece (así se prueba antes de anunciarla)');
  await ctx.close();
  // Se anuncia con la tableta abierta: se entera sola (le pregunta al servidor en la siguiente revisión), sin recargar
  ({ ctx, p, conf } = await telefono(b, APP, NUEVA, { anunciada: 130 }));
  ok(await p.locator('#app-nueva').count() === 0, 'sin anunciar: sin aviso');
  conf.anunciada = 135;
  await p.evaluate(() => window.CA_APP.revisar(false)); await p.waitForTimeout(150);
  ok(/Versión nueva de la app \(135\)/.test(await txt(p, '#app-nueva') || '') && await p.evaluate(() => JSON.parse(localStorage.getItem('ca_cdu_app_anunciada'))) === 135,
     'al anunciarse en el servidor, la tableta abierta se entera en la siguiente revisión (cada 10 minutos), sin recargar la página');
  await ctx.close();

  // ── Anunciada pero aún no publicada (la compilación va en camino): nunca se ofrece más de lo publicado ──
  ({ ctx, p } = await telefono(b, APP, Object.assign({}, NUEVA, { version: 130 }), { anunciada: 135 }));
  ok(await p.locator('#app-nueva').count() === 0, 'anunciada la 135 pero publicada la 130 (la instalada): sin aviso');
  await p.click('#app-version button'); await hasta(async () => !!(await txt(p, '#app-version-msg')));
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-version-msg')) && await p.locator('#app-nueva').count() === 0, '…y «Buscar actualización» dice que ya es la más nueva');
  await ctx.close();

  // ── El permiso de instalar apps: se explica, se abre el ajuste y, si Android cierra la app, sigue al abrirla ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { instala: false }));
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  t = await txt(p, '#app-nueva');
  ok(/Android pide un permiso una sola vez/.test(t) && /Permitir de esta fuente/.test(t) && await btns(p) === 'Abrir el ajuste|Después' && await p.evaluate(() => window.__act) === 0, 'sin el permiso de instalar: primero explica qué activar → ' + t);
  await p.click('#app-nueva button[data-a="ajuste"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 1 && /Activa «Permitir de esta fuente» y regresa/.test(await txt(p, '#app-nueva')) && await p.evaluate(() => +JSON.parse(localStorage.getItem('ca_cdu_app_actualizar')) > 0),
     '«Abrir el ajuste» le pide a la app abrirlo y recuerda que se estaba actualizando');
  await p.evaluate(() => localStorage.setItem('t_instala', '1'));  // el usuario lo permitió y Android 11 cerró la app
  await p.reload(); await lista(p, true);
  await hasta(() => p.evaluate(() => window.__act === 1));
  ok(await p.evaluate(() => window.__act) === 1 && /Descargando la versión nueva…/.test(await txt(p, '#app-nueva')) && await p.evaluate(() => localStorage.getItem('ca_cdu_app_actualizar')) === 'null',
     'al abrir la app otra vez, ya con el permiso, la actualización sigue sola');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { instala: false, rechaza: 'Para actualizar, activa «Permitir de esta fuente» para esta app y vuelve a tocar «Actualizar».' }));
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  await p.click('#app-nueva button[data-a="ajuste"]'); await p.waitForTimeout(300);
  ok(/activa «Permitir de esta fuente» para esta app/.test(await txt(p, '#app-nueva')) && /^Intentar otra vez/.test(await btns(p)), 'si regresa sin permitirlo, el aviso dice qué falta');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { rechaza: 'Ya se está actualizando la app.', codigo: 'OCUPADO' }));
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(/Descargando la versión nueva…/.test(await txt(p, '#app-nueva')), 'si la app ya estaba actualizándose no es un error: sigue mostrando el avance');
  await ctx.close();

  // ── La misma versión: sin aviso (arriba, la versión y el botón); recién actualizada: lo dice ──
  ({ ctx, p } = await telefono(b, { version: 135, actualiza: true }, NUEVA, { antes: 130 }));
  ok(await p.locator('#app-nueva').count() === 0 && /AVBA CDU · versión 135/.test(await txt(p, '#app-version')) && /^App versión 135 · Buscar actualización/.test(await txt(p, '#app-al-dia') || ''),
     'con la versión publicada ya instalada no hay aviso; arriba dice la versión');
  ok(/App actualizada a la versión 135/.test(await txt(p, '#app-version-msg')) && /App actualizada a la versión 135/.test(await txt(p, '#app-aviso-msg') || ''), 'al abrir la app recién actualizada lo dice (arriba y abajo)');
  await p.click('#app-al-dia button'); await hasta(async () => /Ya tienes/.test(await txt(p, '#app-aviso-msg') || ''));
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-aviso-msg') || ''), '«Buscar actualización» (arriba): ya tienes la más nueva');
  await ctx.close();

  // ── Una app que no sabe actualizarse sola: se baja con el navegador ──
  ({ ctx, p } = await telefono(b, { version: 130 }, NUEVA));
  ok(await btns(p) === 'Actualizar' && /\(135\)/.test(await txt(p, '#app-nueva') || ''), 'la app que no sabe actualizarse sola también tiene su línea fija');
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  t = await txt(p, '#app-nueva');
  ok(/Hay una versión nueva de la app \(versión 135\)/.test(t) && /Se abre el navegador y la descarga/.test(t) && /Sólo esta vez/.test(t) && /no la desinstales/.test(t) && await btns(p) === 'Descargar la versión nueva|Después',
     'al abrirla: «Descargar la versión nueva» (sólo esta vez, y que no la desinstalen) → ' + t);
  await p.click('#app-nueva button[data-a="navegador"]'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.__abiertos)).join() === APK, '…abre la APK de CDU en el navegador del teléfono');
  await ctx.close();

  // ── Sin el archivo de la versión publicada: vale la versión anunciada ──
  ({ ctx, p } = await telefono(b, { version: 130 }, null, { anunciada: 132 }));
  t = await txt(p, '#app-nueva');
  ok(t && /^⬆ Versión nueva de la app Actualizar$/.test(t), 'sin el archivo de la versión, una app anterior a la anunciada también recibe el aviso → ' + t);
  await ctx.close();
  ({ ctx, p } = await telefono(b, { version: 9999, actualiza: true }, null, { anunciada: 132 }));
  ok(await p.locator('#app-nueva').count() === 0, '…y una app al día, no');
  await ctx.close();

  // ── La versión publicada está firmada con otra llave: no se ofrece instalarla encima ──
  ({ ctx, p } = await telefono(b, { version: 130, actualiza: true, firma: '11223344' }, NUEVA));
  t = await txt(p, '#app-nueva');
  ok(/no se puede instalar encima de ésta/.test(t) && /avisa a Administración AVBA antes de desinstalar/i.test(t) && await p.locator('#app-nueva button').count() === 0, 'otra firma: avisa y no ofrece instalar (desinstalar borraría lo guardado) → ' + t);
  await ctx.close();

  // ── También en las otras pantallas que abre la app: una franja fija arriba ──
  const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACIÓN' };
  for (const [pagina, op] of [['login.html', { sinSesion: true }], ['index.html', { ses: ADMIN }]]) {
    ({ ctx, p } = await telefono(b, APP, NUEVA, Object.assign({ pagina }, op)));
    ok(/Versión nueva de la app \(135\)/.test(await txt(p, '#app-nueva') || '') && p.url().endsWith(pagina) && await p.evaluate(() => document.body.firstElementChild.id === 'app-aviso' && getComputedStyle(document.body.firstElementChild).position === 'sticky')
       && !p.errores.length, pagina + ': el aviso también sale ahí, en una franja fija arriba');
    await ctx.close();
  }
  ({ ctx, p } = await telefono(b, { version: 135, actualiza: true }, NUEVA, { pagina: 'index.html', ses: ADMIN }));
  ok(await p.locator('#app-aviso').count() === 0 && /Buscar actualización/.test(await txt(p, '#app-version') || ''), 'index.html al día: sin franja (abajo quedan la versión y el botón)');
  await ctx.close();

  // ── La tableta sola (el guardia la dejó en «Siempre ENTRADA»): con una versión anunciada, la cámara de QR no tapa el aviso ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { modo: 'E' }));
  await p.waitForTimeout(4000);                                   // (sin versión anunciada, más abajo, la cámara se abre en ese tiempo)
  ok(await p.evaluate(() => window.__cam.abiertas) === 0 && await p.isHidden('#lqr') && /Versión nueva de la app/.test(await txt(p, '#app-nueva') || ''), 'con una versión anunciada, la tableta sola espera a abrir la cámara y el aviso queda a la vista');
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="despues"]');
  t = await camaraSola(p);
  ok(/ENTRADA/.test(t) && await btns(p) === 'Actualizar', 'al tocar «Después», la tableta empieza a leer sola: abre la cámara de QR («' + t + '») y el aviso sigue arriba, en una línea');
  ok(await p.evaluate(() => window.__nativo) === 0, '…la de la página: en CDU no se usa el lector de la credencial que trae la app');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { modo: 'E', esperaLeer: 1500 }));
  t = await camaraSola(p);
  ok(/ENTRADA/.test(t) && await p.locator('#app-nueva').count() === 1, 'si nadie decide, pasado el tiempo de espera la tableta lee sola (el aviso sigue arriba)');
  ok(await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('ca_cdu_app_despues')); return !!d && d.v === 135; }), '…y por 8 horas ya no espera cada vez que se abre la cámara');
  let renglones = await leerEnLaTableta(p, 'AVBA-0287', 'RAMIRO ESTEBAN');
  ok((renglones || []).some(x => /Hay una versión nueva de la app \(135\): sal de la cámara y toca «Actualizar» arriba/.test(x)),
     'con la cámara abierta (tapa la página), la pantalla de cada lectura lo recuerda: ' + (renglones ? renglones.join(' / ') : 'sin resultado'));
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();
  // La lectura continua que el guardia había elegido (la tableta en «Normal»), sin versión anunciada
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', anunciada: 130 }));
  t = await camaraSola(p);
  ok(/ENTRADA/.test(t) && await p.locator('#app-nueva').count() === 0, 'sin versión anunciada, la lectura continua que dejó el guardia sigue sola, sin esperar');
  renglones = await leerEnLaTableta(p, 'AVBA-0412', 'ANA SOFIA');
  ok(renglones && renglones.length > 0 && !renglones.some(x => /versión nueva/.test(x)), '…y la pantalla de la lectura no dice nada de la app: ' + (renglones ? renglones.join(' / ') : 'sin resultado'));
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
