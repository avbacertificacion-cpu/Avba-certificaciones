// La app avisa cuando hay una versión nueva y se actualiza con un botón (js/app-actualizar.js), con la app simulada:
//  · en un navegador no pinta nada;
//  · el aviso es FIJO y discreto: una línea arriba (en la caseta, dentro de su encabezado fijo; en las demás pantallas, una
//    franja fija), que no se va con el scroll ni se quita con «Después» (sólo se regresa a una línea); sin nada que
//    actualizar, arriba quedan la versión y «Buscar actualización»;
//  · PUBLICADA no es ANUNCIADA: el aviso sale solo sólo si la versión instalada es menor que la anunciada (la regla appMinima,
//    que la app le pregunta al servidor: APP_ANUNCIADA); una tableta abierta se entera sin recargar; una versión publicada
//    sin anunciar sólo la ofrece «Buscar actualización»; nunca se ofrece más de lo publicado;
//  · la app que sabe actualizarse: «Actualizar ahora», avance (descargando, instalando), errores, «Después», y el permiso
//    de instalar (se explica, se abre el ajuste y, si Android cierra la app, sigue al abrirla);
//  · la app anterior: «Descargar la versión nueva» (abre la APK en el navegador); otra firma: no ofrece instalar;
//  · el equipo fijo: con una versión anunciada, la lectura continua espera a que se decida (o un minuto) y, con la cámara
//    abierta, el panel de cada lectura lo recuerda.
// La versión publicada (descargas/avba-control-accesos.json) y la anunciada se simulan; el instalador de Android sólo se prueba en un teléfono.
const { chromium } = require('playwright');
const B = 'http://localhost:8794/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const SES = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' };

// Un teléfono: «app» = lo que responde LectorTarjeta.disponible() (null: es un navegador); «publicada» = el JSON de la descarga
// (null: no existe); «anunciada» = la versión anunciada que responde el servidor (conf.anunciada: se puede cambiar a media prueba).
async function telefono(b, app, publicada, o = {}) {
  const conf = { anunciada: o.anunciada === undefined ? 125 : o.anunciada };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.route('**/descargas/avba-control-accesos.json*', r => publicada ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(publicada) }) : r.fulfill({ status: 404, body: 'no' }));
  await ctx.route(/action=APP_ANUNCIADA/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', version: conf.anunciada }) }));
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async r => {
    const resp = await r.fetch(); const j = await resp.json();
    if (j && j.reglas) j.reglas.appMinima = conf.anunciada;
    await r.fulfill({ response: resp, json: j });
  });
  await ctx.addInitScript(([ses, app, o, anunciada]) => {
    if (!sessionStorage.getItem('ya')) {
      if (!o.sinSesion) localStorage.setItem('ca_sesion', JSON.stringify(o.ses || ses));
      sessionStorage.setItem('ya', '1');
      localStorage.setItem('ca_tarjeta_reglas', JSON.stringify({ appMinima: anunciada }));
      if (o.carril) localStorage.setItem('ca_accesos_carril', JSON.stringify(o.carril));
      if (o.antes) localStorage.setItem('ca_app_version', String(o.antes));
      if (o.instala === false) localStorage.setItem('t_instala', '0');
    }
    if (o.esperaLeer) window.CA_APP_ESPERA_LEER = o.esperaLeer;
    if (!app) return;
    window.__ev = {}; window.__act = 0; window.__cont = 0; window.__abiertos = []; window.__mostrados = [];
    window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
    const yo = () => Object.assign({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true }, app,
      app.actualiza ? { instala: localStorage.getItem('t_instala') !== '0' } : {});
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: Object.assign({
      disponible: () => Promise.resolve(yo()),
      abrir: x => { window.__abiertos.push(x.url); return Promise.resolve(); },
      addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
      leer: () => Promise.resolve({ cancelado: true }), continuo: () => { window.__cont++; return Promise.resolve({ iniciado: true }); },
      mostrar: d => { window.__mostrados.push(d); return Promise.resolve({}); }, detener: () => Promise.resolve(), base: () => Promise.resolve({}),
    }, app.actualiza ? { actualizar: () => {
      window.__act++;
      if (o.rechaza) return Promise.reject(Object.assign(new Error(o.rechaza), { code: o.codigo || 'SIN_PERMISO' }));
      if (!yo().instala) return new Promise(() => {});                       // se abrió el ajuste de Android: no contesta hasta volver
      return Promise.resolve({ iniciado: true });
    } } : {}) } };
  }, [SES, app, o, conf.anunciada]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + (o.pagina || 'accesos.html')); await p.waitForTimeout(o.espera || 1800);
  return { ctx, p, conf };
}
const txt = async (p, sel) => (await p.locator(sel).count()) ? (await p.textContent(sel)).replace(/\s+/g, ' ').trim() : null;
const btns = async p => (await p.locator('#app-nueva button').allTextContents()).join('|');
const NUEVA = { version: 125, bytes: 33554432, sha256: 'ab'.repeat(32), firma: 'AA:BB:CC:DD', fecha: '2026-11-29T12:00:00Z' };
const APP = { version: 122, actualiza: true, firma: 'AABBCCDD' };

(async () => {
  const b = await chromium.launch();

  // ── En un navegador (sin la app): nada ──
  let { ctx, p, conf } = await telefono(b, null, NUEVA);
  ok(await p.locator('#app-nueva').count() === 0 && await p.locator('#app-version').count() === 0 && await p.isHidden('#app-aviso'), 'en un navegador no hay aviso ni «Buscar actualización»');
  await ctx.close();

  // ── La app que sabe actualizarse, con una versión nueva publicada y anunciada ──
  ({ ctx, p } = await telefono(b, APP, NUEVA));
  let t = await txt(p, '#app-nueva');
  ok(t && /^⬆ Versión nueva de la app \(125\) Actualizar$/.test(t) && await btns(p) === 'Actualizar' && await p.evaluate(() => !!document.querySelector('header.barra #app-aviso #app-nueva')),
     'arriba, dentro del encabezado fijo de la caseta: una línea discreta con su botón «Actualizar» → ' + t);
  await p.evaluate(() => { document.body.style.minHeight = '5000px'; window.scrollTo(0, 3000); }); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const r = document.getElementById('app-nueva').getBoundingClientRect(); return window.scrollY > 1000 && r.top >= 0 && r.bottom <= innerHeight; }),
     'es fija: al bajar por la página sigue a la vista');
  await p.evaluate(() => window.scrollTo(0, 0));
  ok(await p.evaluate(() => document.getElementById('app-nueva').getBoundingClientRect().height) < 60, 'y discreta: una sola línea (menos de 60 px de alto en el teléfono)');
  ok(/App AVBA Control de Accesos · versión 122 · Buscar actualización/.test(await txt(p, '#app-version')), 'abajo: la versión instalada y «Buscar actualización»');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await p.screenshot({ path: __dirname + '/app_aviso_linea.png' });
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(200);
  t = await txt(p, '#app-nueva');
  ok(/Hay una versión nueva de la app \(versión 125\)/.test(t) && /32 MB; mejor con Wi-Fi/.test(t) && /no se pierde/.test(t) && await btns(p) === 'Actualizar ahora|Después|o descárgala con el navegador',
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
  ok((await p.evaluate(() => window.__abiertos)).join() === B + 'descargas/avba-control-accesos.apk', 'la descarga con el navegador abre la APK del sitio');
  await p.click('#app-nueva button[data-a="actualizar"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__act) === 2, '«Intentar otra vez» vuelve a llamar al actualizador');
  await p.evaluate(() => window.__emitir('actualizacion', { estado: 'error', mensaje: 'Sin conexión.' })); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="despues"]'); await p.waitForTimeout(200);
  ok(/^⬆ Versión nueva de la app \(125\) Actualizar$/.test(await txt(p, '#app-nueva') || '') && await btns(p) === 'Actualizar', '«Después» la regresa a una línea: no se quita (es fija)');
  await p.reload(); await p.waitForTimeout(1800);
  ok(await btns(p) === 'Actualizar' && /\(125\)/.test(await txt(p, '#app-nueva') || ''), '…y al recargar sigue ahí');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── Publicada pero todavía no anunciada (122): no le sale a nadie; con «Buscar actualización» (arriba), sí ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { anunciada: 122 }));
  await p.waitForTimeout(8500);                                   // también después de la segunda revisión
  ok(await p.locator('#app-nueva').count() === 0 && /^App versión 122 · Buscar actualización$/.test(await txt(p, '#app-al-dia') || '') && await p.evaluate(() => !!document.querySelector('header.barra #app-al-dia')),
     'una versión publicada sin anunciar no pone el aviso; arriba, en el encabezado, quedan la versión y «Buscar actualización»');
  await p.click('#app-al-dia button'); await p.waitForTimeout(600);
  ok(/Versión nueva de la app \(125\)/.test(await txt(p, '#app-nueva') || '') && await btns(p) === 'Actualizar', '…y ese botón sí la ofrece (así se prueba antes de anunciarla)');
  await ctx.close();
  // Se anuncia con la tableta abierta: se entera sola (le pregunta al servidor en la siguiente revisión), sin recargar
  ({ ctx, p, conf } = await telefono(b, APP, NUEVA, { anunciada: 122 }));
  ok(await p.locator('#app-nueva').count() === 0, 'sin anunciar: sin aviso');
  conf.anunciada = 125;
  await p.evaluate(() => window.CA_APP.revisar(false)); await p.waitForTimeout(600);
  ok(/Versión nueva de la app \(125\)/.test(await txt(p, '#app-nueva') || '') && await p.evaluate(() => JSON.parse(localStorage.getItem('ca_app_anunciada'))) === 125,
     'al anunciarse en el servidor, la tableta abierta se entera en la siguiente revisión (cada 10 minutos), sin recargar la página');
  await ctx.close();

  // ── Anunciada pero aún no publicada (la compilación va en camino): nunca se ofrece más de lo publicado ──
  ({ ctx, p } = await telefono(b, APP, Object.assign({}, NUEVA, { version: 122 }), { anunciada: 125 }));
  ok(await p.locator('#app-nueva').count() === 0, 'anunciada la 125 pero publicada la 122 (la instalada): sin aviso');
  await p.click('#app-version button'); await p.waitForTimeout(600);
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-version-msg')) && await p.locator('#app-nueva').count() === 0, '…y «Buscar actualización» dice que ya es la más nueva');
  await ctx.close();

  // ── El permiso de instalar apps: se explica, se abre el ajuste y, si Android cierra la app, sigue al abrirla ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { instala: false }));
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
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
  ({ ctx, p } = await telefono(b, { version: 125, actualiza: true }, NUEVA, { antes: 122, espera: 900 }));
  ok(await p.locator('#app-nueva').count() === 0 && /versión 125/.test(await txt(p, '#app-version')) && /^App versión 125 · Buscar actualización/.test(await txt(p, '#app-al-dia') || ''),
     'con la versión publicada ya instalada no hay aviso; arriba dice la versión');
  ok(/App actualizada a la versión 125/.test(await txt(p, '#app-version-msg')) && /App actualizada a la versión 125/.test(await txt(p, '#app-aviso-msg') || ''), 'al abrir la app recién actualizada lo dice (arriba y abajo)');
  await p.click('#app-al-dia button'); await p.waitForTimeout(600);
  ok(/Ya tienes la versión más nueva de la app/.test(await txt(p, '#app-aviso-msg') || ''), '«Buscar actualización» (arriba): ya tienes la más nueva');
  await ctx.close();

  // ── La app anterior (no sabe actualizarse sola): se baja con el navegador ──
  ({ ctx, p } = await telefono(b, { version: 121 }, NUEVA));
  ok(await btns(p) === 'Actualizar' && /\(125\)/.test(await txt(p, '#app-nueva') || ''), 'la app anterior también tiene su línea fija');
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  t = await txt(p, '#app-nueva');
  ok(/Hay una versión nueva de la app \(versión 125\)/.test(t) && /Se abre el navegador y la descarga/.test(t) && /Sólo esta vez/.test(t) && /no la desinstales/.test(t) && await btns(p) === 'Descargar la versión nueva|Después',
     'al abrirla: «Descargar la versión nueva» (sólo esta vez, y que no la desinstalen) → ' + t);
  await p.click('#app-nueva button[data-a="navegador"]'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.__abiertos)).join() === B + 'descargas/avba-control-accesos.apk', '…abre la APK en el navegador del teléfono');
  await ctx.close();

  // ── Sin el archivo de la versión publicada: vale la versión anunciada ──
  ({ ctx, p } = await telefono(b, { version: 110 }, null, { anunciada: 122 }));
  t = await txt(p, '#app-nueva');
  ok(t && /^⬆ Versión nueva de la app Actualizar$/.test(t), 'sin el archivo de la versión, una app anterior a la anunciada también recibe el aviso → ' + t);
  await ctx.close();
  ({ ctx, p } = await telefono(b, { version: 9999, actualiza: true }, null, { anunciada: 122 }));
  ok(await p.locator('#app-nueva').count() === 0, '…y una app al día, no');
  await ctx.close();

  // ── La versión publicada está firmada con otra llave: no se ofrece instalarla encima ──
  ({ ctx, p } = await telefono(b, { version: 122, actualiza: true, firma: '11223344' }, NUEVA));
  t = await txt(p, '#app-nueva');
  ok(/no se puede instalar encima de ésta/.test(t) && /avisa a Administración AVBA antes de desinstalar/i.test(t) && await p.locator('#app-nueva button').count() === 0, 'otra firma: avisa y no ofrece instalar (desinstalar borraría lo guardado) → ' + t);
  await ctx.close();

  // ── También en las otras pantallas que abre la app: una franja fija arriba ──
  const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACIÓN' };
  for (const [pagina, op] of [['login.html', { sinSesion: true }], ['index.html', { ses: ADMIN }]]) {
    ({ ctx, p } = await telefono(b, APP, NUEVA, Object.assign({ pagina }, op)));
    ok(/Versión nueva de la app \(125\)/.test(await txt(p, '#app-nueva') || '') && p.url().endsWith(pagina) && await p.evaluate(() => document.body.firstElementChild.id === 'app-aviso' && getComputedStyle(document.body.firstElementChild).position === 'sticky')
       && !p.errores.length, pagina + ': el aviso también sale ahí, en una franja fija arriba');
    await ctx.close();
  }
  ({ ctx, p } = await telefono(b, { version: 125, actualiza: true }, NUEVA, { pagina: 'index.html', ses: ADMIN }));
  ok(await p.locator('#app-aviso').count() === 0 && /Buscar actualización/.test(await txt(p, '#app-version') || ''), 'index.html al día: sin franja (abajo quedan la versión y el botón)');
  await ctx.close();

  // ── El equipo fijo (lectura continua recordada): con una versión anunciada, la cámara no tapa el aviso ──
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', espera: 3500 }));
  ok(await p.evaluate(() => window.__cont) === 0 && /Versión nueva de la app/.test(await txt(p, '#app-nueva') || ''), 'con una versión anunciada, la lectura continua espera y el aviso queda a la vista');
  await p.click('#app-nueva button[data-a="ver"]'); await p.waitForTimeout(150);
  await p.click('#app-nueva button[data-a="despues"]'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => window.__cont) === 1 && await btns(p) === 'Actualizar', 'al tocar «Después», el equipo empieza a leer solo (el aviso sigue arriba, en una línea)');
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', esperaLeer: 1500, espera: 6500 }));
  ok(await p.evaluate(() => window.__cont) === 1 && await p.locator('#app-nueva').count() === 1, 'si nadie decide, pasado el tiempo de espera el equipo lee solo (el aviso sigue arriba)');
  ok(await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('ca_app_despues')); return !!d && d.v === 125; }), '…y por 8 horas ya no espera cada vez que se abre la cámara');
  await p.evaluate(() => window.__emitir('lectura', { codigo: '00287', nombre: '', texto: 'ID: 00287', continuo: true, ms: 500 })); await p.waitForTimeout(1200);
  const m = await p.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
  ok(m && (m.lineas || []).some(x => /Hay una versión nueva de la app \(125\): sal de la cámara y toca «Actualizar» arriba/.test(x)),
     'con la cámara abierta (tapa la página), el panel de cada lectura lo recuerda: ' + (m ? (m.lineas || []).join(' / ') : 'sin panel'));
  await ctx.close();
  ({ ctx, p } = await telefono(b, APP, NUEVA, { carril: 'entrada', anunciada: 122, espera: 3500 }));
  ok(await p.evaluate(() => window.__cont) === 1 && await p.locator('#app-nueva').count() === 0, 'sin versión anunciada, el equipo fijo lee solo como siempre');
  await p.evaluate(() => window.__emitir('lectura', { codigo: '00288', nombre: '', texto: 'ID: 00288', continuo: true, ms: 500 })); await p.waitForTimeout(1200);
  const m2 = await p.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
  ok(m2 && !(m2.lineas || []).some(x => /versión nueva/.test(x)), '…y su panel no dice nada de la app');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
