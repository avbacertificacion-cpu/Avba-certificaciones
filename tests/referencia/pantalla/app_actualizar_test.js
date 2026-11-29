// La app avisa cuando hay una versión nueva y se actualiza con un botón (js/app-actualizar.js), con la app simulada:
//  · en un navegador no pinta nada;
//  · PUBLICADA no es ANUNCIADA: la franja sale sola sólo si la versión instalada es menor que la regla appMinima; una
//    versión publicada sin anunciar sólo la ofrece «Buscar actualización»; nunca se ofrece más de lo publicado;
//  · la app que sabe actualizarse: «Actualizar ahora», avance (descargando, instalando), errores, «Después», y el permiso
//    de instalar (se explica, se abre el ajuste y, si Android cierra la app, sigue al abrirla);
//  · la app anterior: «Descargar la versión nueva» (abre la APK en el navegador); otra firma: no ofrece instalar;
//  · el equipo fijo: con una versión anunciada, la lectura continua espera a que se decida (o un minuto).
// La versión publicada (descargas/avba-control-accesos.json) y la regla se simulan; el instalador de Android sólo se prueba en un teléfono.
const { chromium } = require('playwright');
const B = 'http://localhost:8794/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const SES = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' };

// Un teléfono: «app» = lo que responde LectorTarjeta.disponible() (null: es un navegador); «publicada» = el JSON de la descarga
// (null: no existe); «anunciada» = la regla appMinima que entrega el servidor y la que el teléfono ya tenía guardada.
async function telefono(b, app, publicada, o = {}) {
  const anunciada = o.anunciada === undefined ? 125 : o.anunciada;
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.route('**/descargas/avba-control-accesos.json*', r => publicada ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(publicada) }) : r.fulfill({ status: 404, body: 'no' }));
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async r => {
    const resp = await r.fetch(); const j = await resp.json();
    if (j && j.reglas) j.reglas.appMinima = anunciada;
    await r.fulfill({ response: resp, json: j });
  });
  await ctx.addInitScript(([ses, app, o, anunciada]) => {
    if (!sessionStorage.getItem('ya')) {
      localStorage.setItem('ca_sesion', JSON.stringify(ses)); sessionStorage.setItem('ya', '1');
      localStorage.setItem('ca_tarjeta_reglas', JSON.stringify({ appMinima: anunciada }));
      if (o.carril) localStorage.setItem('ca_accesos_carril', JSON.stringify(o.carril));
      if (o.antes) localStorage.setItem('ca_app_version', String(o.antes));
      if (o.instala === false) localStorage.setItem('t_instala', '0');
    }
    if (o.esperaLeer) window.CA_APP_ESPERA_LEER = o.esperaLeer;
    if (!app) return;
    window.__ev = {}; window.__act = 0; window.__cont = 0; window.__abiertos = [];
    window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
    const yo = () => Object.assign({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true }, app,
      app.actualiza ? { instala: localStorage.getItem('t_instala') !== '0' } : {});
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: Object.assign({
      disponible: () => Promise.resolve(yo()),
      abrir: x => { window.__abiertos.push(x.url); return Promise.resolve(); },
      addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
      leer: () => Promise.resolve({ cancelado: true }), continuo: () => { window.__cont++; return Promise.resolve({ iniciado: true }); },
      mostrar: () => Promise.resolve({}), detener: () => Promise.resolve(), base: () => Promise.resolve({}),
    }, app.actualiza ? { actualizar: () => {
      window.__act++;
      if (o.rechaza) return Promise.reject(Object.assign(new Error(o.rechaza), { code: o.codigo || 'SIN_PERMISO' }));
      if (!yo().instala) return new Promise(() => {});                       // se abrió el ajuste de Android: no contesta hasta volver
      return Promise.resolve({ iniciado: true });
    } } : {}) } };
  }, [SES, app, o, anunciada]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + (o.pagina || 'accesos.html')); await p.waitForTimeout(o.espera || 1800);
  return { ctx, p };
}
const txt = async (p, sel) => (await p.locator(sel).count()) ? (await p.textContent(sel)).replace(/\s+/g, ' ').trim() : null;
const btns = async p => (await p.locator('#app-nueva button').allTextContents()).join('|');
const NUEVA = { version: 125, bytes: 33554432, sha256: 'ab'.repeat(32), firma: 'AA:BB:CC:DD', fecha: '2026-11-29T12:00:00Z' };
const APP = { version: 122, actualiza: true, firma: 'AABBCCDD' };

(async () => {
  const b = await chromium.launch();

  // ── En un navegador (sin la app): nada ──
  let { ctx, p } = await telefono(b, null, NUEVA);
  ok(await p.locator('#app-nueva').count() === 0 && await p.locator('#app-version').count() === 0, 'en un navegador no hay franja ni «Buscar actualización»');
  await ctx.close();

  // ── La app que sabe actualizarse, con una versión nueva publicada y anunciada ──
  ({ ctx, p } = await telefono(b, APP, NUEVA));
  let t = await txt(p, '#app-nueva');
  ok(t && /Hay una versión nueva de la app \(versión 125\)/.test(t) && /32 MB; mejor con Wi-Fi/.test(t) && /no se pierde/.test(t), 'franja arriba: hay una versión nueva, cuánto pesa y que no se pierde nada → ' + t);
  ok(await p.evaluate(() => document.body.firstElementChild.id === 'app-nueva') && await btns(p) === 'Actualizar ahora|Después|o descárgala con el navegador', 'con «Actualizar ahora», «Después» y la salida por el navegador, lo primero de la página');
  ok(/App AVBA Control de Accesos · versión 122 · Buscar actualización/.test(await txt(p, '#app-version')), 'abajo: la versión instalada y «Buscar actualización»');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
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
  ok((await p.evaluate(() => window.__abiertos)).join() === B + 'descargas/avba-control-accesos.apk', 'la descarga con el navegador abre la APK del sitio');
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 2, '«Intentar otra vez» vuelve a llamar al actualizador');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'error', mensaje: 'Sin conexión.' })); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="despues"]'); await p.waitForTimeout(200);
  ok(await p.locator('#app-nueva').count() === 0, '«Después» quita la franja');
  await p.reload(); await p.waitForTimeout(1800);
  ok(await p.locator('#app-nueva').count() === 0 && await p.locator('#app-version').count() === 1, '…y no regresa al recargar (se dejó para después)');
  await p.click('#app-version button'); await p.waitForTimeout(600);
  ok(/versión 125/.test(await txt(p, '#app-nueva') || ''), '«Buscar actualización» la vuelve a mostrar');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── Publicada pero todavía no anunciada (regla en 122): no le sale a nadie; con «Buscar actualización», sí ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { anunciada: 122 }));
  await p.waitForTimeout(8500);                                   // también después de la segunda revisión
  ok(await p.locator('#app-nueva').count() === 0, 'una versión publicada sin anunciar no pone la franja');
  await p.click('#app-version button'); await p.waitForTimeout(600);
  ok(/Hay una versión nueva de la app \(versión 125\)/.test(await txt(p, '#app-nueva') || '') && /^Actualizar ahora/.test(await btns(p)), '…pero «Buscar actualización» sí la ofrece (así se prueba antes de anunciarla)');
  await ctx.close();

  // ── Anunciada pero aún no publicada (la compilación va en camino): nunca se ofrece más de lo publicado ──
  ({ ctx, p } = await telefono(b, APP, Object.assign({}, NUEVA, { version: 122 }), { anunciada: 125 }));
  ok(await p.locator('#app-nueva').count() === 0, 'anunciada la 125 pero publicada la 122 (la instalada): sin franja');
  await p.click('#app-version button'); await p.waitForTimeout(600);
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-version-msg')) && await p.locator('#app-nueva').count() === 0, '…y «Buscar actualización» dice que ya es la más nueva');
  await ctx.close();

  // ── El permiso de instalar apps: se explica, se abre el ajuste y, si Android cierra la app, sigue al abrirla ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { instala: false }));
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  t = await txt(p, '#app-nueva');
  ok(/Android pide un permiso una sola vez/.test(t) && /Permitir de esta fuente/.test(t) && await btns(p) === 'Abrir el ajuste|Después' && await p.evaluate(() => window.__act) === 0, 'sin el permiso de instalar: primero explica qué activar → ' + t);
  await p.click('#app-nueva button[data-a="ajuste"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 1 && /Activa «Permitir de esta fuente» y regresa/.test(await txt(p, '#app-nueva')) && await p.evaluate(() => +JSON.parse(localStorage.getItem('ca_app_actualizar')) > 0),
     '«Abrir el ajuste» le pide a la app abrirlo y recuerda que se estaba actualizando');
  await p.evaluate(() => localStorage.setItem('t_instala', '1'));  // el usuario lo permitió y Android 11 cerró la app
  await p.reload(); await p.waitForTimeout(1800);
  ok(await p.evaluate(() => window.__act) === 1 && /Descargando la versión nueva…/.test(await txt(p, '#app-nueva')) && await p.evaluate(() => localStorage.getItem('ca_app_actualizar')) === 'null',
     'al abrir la app otra vez, ya con el permiso, la actualización sigue sola');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { instala: false, rechaza: 'Para actualizar, activa «Permitir de esta fuente» para esta app y vuelve a tocar «Actualizar».' }));
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  await p.click('#app-nueva button[data-a="ajuste"]'); await p.waitForTimeout(300);
  ok(/activa «Permitir de esta fuente» para esta app/.test(await txt(p, '#app-nueva')) && /^Intentar otra vez/.test(await btns(p)), 'si regresa sin permitirlo, la franja dice qué falta');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { rechaza: 'Ya se está actualizando la app.', codigo: 'OCUPADO' }));
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(/Descargando la versión nueva…/.test(await txt(p, '#app-nueva')), 'si la app ya estaba actualizándose no es un error: sigue mostrando el avance');
  await ctx.close();

  // ── La misma versión: sin franja; recién actualizada: lo dice ──
  ({ ctx, p } = await telefono(b, { version: 125, actualiza: true }, NUEVA, { antes: 122, espera: 900 }));
  ok(await p.locator('#app-nueva').count() === 0 && /versión 125/.test(await txt(p, '#app-version')), 'con la versión publicada ya instalada no hay franja');
  ok(/App actualizada a la versión 125/.test(await txt(p, '#app-version-msg')), 'al abrir la app recién actualizada lo dice abajo');
  await p.click('#app-version button'); await p.waitForTimeout(600);
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-version-msg')), '«Buscar actualización»: ya tienes la más nueva');
  await ctx.close();

  // ── La app anterior (no sabe actualizarse sola): se baja con el navegador ──
  ({ ctx, p } = await telefono(b, { version: 121 }, NUEVA));
  t = await txt(p, '#app-nueva');
  ok(/Hay una versión nueva de la app \(versión 125\)/.test(t) && /Se abre el navegador y la descarga/.test(t) && /Sólo esta vez/.test(t) && /no la desinstales/.test(t) && await btns(p) === 'Descargar la versión nueva|Después',
     'la app anterior: «Descargar la versión nueva» (sólo esta vez, y que no la desinstalen) → ' + t);
  await p.click('#app-nueva button[data-a="navegador"]'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.__abiertos)).join() === B + 'descargas/avba-control-accesos.apk', '…abre la APK en el navegador del teléfono');
  await ctx.close();

  // ── Sin el archivo de la versión publicada: vale la regla appMinima del lector ──
  ({ ctx, p } = await telefono(b, { version: 110 }, null, { anunciada: 122 }));
  t = await txt(p, '#app-nueva');
  ok(t && /Hay una versión nueva de la app\./.test(t) && !/versión \d/.test(t), 'sin el archivo de la versión, una app anterior a la anunciada también recibe el aviso → ' + t);
  await ctx.close();
  ({ ctx, p } = await telefono(b, { version: 9999, actualiza: true }, null, { anunciada: 122 }));
  ok(await p.locator('#app-nueva').count() === 0, '…y una app al día, no');
  await ctx.close();

  // ── La versión publicada está firmada con otra llave: no se ofrece instalarla encima ──
  ({ ctx, p } = await telefono(b, { version: 122, actualiza: true, firma: '11223344' }, NUEVA));
  t = await txt(p, '#app-nueva');
  ok(/no se puede instalar encima de ésta/.test(t) && /Avisa a Administración AVBA antes de desinstalar/.test(t) && await p.locator('#app-nueva button').count() === 0, 'otra firma: avisa y no ofrece instalar (desinstalar borraría lo guardado) → ' + t);
  await ctx.close();

  // ── También en las otras pantallas que abre la app ──
  for (const pagina of ['login.html', 'index.html']) {
    ({ ctx, p } = await telefono(b, APP, NUEVA, { pagina }));
    ok(/versión 125/.test(await txt(p, '#app-nueva') || '') && !p.errores.length, pagina + ': la franja también sale ahí');
    await ctx.close();
  }

  // ── El equipo fijo (lectura continua recordada): con una versión anunciada, la cámara no tapa el aviso ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', espera: 3500 }));
  ok(await p.evaluate(() => window.__cont) === 0 && /Hay una versión nueva de la app/.test(await txt(p, '#app-nueva') || ''), 'con una versión anunciada, la lectura continua espera y la franja queda a la vista');
  await p.click('#app-nueva button[data-a="despues"]'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => window.__cont) === 1, 'al tocar «Después», el equipo empieza a leer solo');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', esperaLeer: 1500, espera: 6500 }));
  ok(await p.evaluate(() => window.__cont) === 1 && await p.locator('#app-nueva').count() === 1, 'si nadie decide, pasado el tiempo de espera el equipo lee solo (la franja queda para después)');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', anunciada: 122, espera: 3500 }));
  ok(await p.evaluate(() => window.__cont) === 1 && await p.locator('#app-nueva').count() === 0, 'sin versión anunciada, el equipo fijo lee solo como siempre');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
