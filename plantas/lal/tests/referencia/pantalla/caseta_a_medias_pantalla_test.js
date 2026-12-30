// LAL: LA CASETA QUE SE ABRIÓ A MEDIAS LO VUELVE A INTENTAR SOLA (30/12/2026, cuidado 9). Se recarga sola al publicarse una versión, sin nadie enfrente: si la señal fallaba justo a media carga (un programa que
// no llegó, la página cortada) se quedaba en «no terminó de abrir», sin leer ningún QR, hasta que alguien la tocara. Contra LAL (plantas.sh). La cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const C = require('./caseta_comun.js');
const { ok, espera, hasta, regs, LAL } = C;
(async () => {
  const b = await chromium.launch();
  try {
    const id = await C.personas({ ana: 'Ana Sofía Lara Gil', omar: 'Omar Rivas Neri', saul: 'Saúl Ibarra Cano' });
    const abrir = async (falla, otra = 1500, completa = 0) => {
      const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', permissions: ['camera'], serviceWorkers: 'block' });
      await ctx.addInitScript(([s, otra, completa]) => { if (completa) window.CA_COMPLETA_MS = completa; if (!localStorage.getItem('ca_lal_sesion')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); localStorage.setItem('ca_lal_accesos_modo_equipo', '"A"'); } window.CA_FIJO_VUELVE_MS = 2500; window.CA_OTRA_MS = otra; }, [C.sesion('punto1'), otra, completa]);
      await ctx.addInitScript(C.camara); ctx.setDefaultTimeout(12000);
      const p = await ctx.newPage(); p.veces = 0; p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
      p.on('request', r => { if (r.isNavigationRequest() && /accesos\.html/.test(r.url())) p.veces++; });
      await falla(p); await p.goto(LAL + 'accesos.html').catch(() => {}); return p;
    };
    const aviso = p => p.isVisible('#falla-arranque').catch(() => false);
    const una = (p, que, hacer) => { let n = 0; return p.route(que, r => ++n === 1 ? hacer(r) : r.continue()); };

    // ── 1) Un programa que no llegó (el servidor contestó un error una vez) ──
    let p = await abrir(p => una(p, '**/js/lector-qr.js*', r => r.fulfill({ status: 503, body: '' })));
    ok(await hasta(() => aviso(p), 6000) && /Si nadie la toca, lo intenta sola/.test(await p.textContent('#falla-arranque')), 'un programa no llegó: se dice, y que lo intenta sola');
    ok(await hasta(async () => p.veces === 2 && !await aviso(p) && await p.evaluate(() => window.CA_ARRANQUE_OK === true), 9000), 'sin que nadie la toque, se vuelve a abrir y queda bien (' + p.veces + ' veces)');
    await C.conCamara(p); await C.pasar(p, id.ana); ok(await hasta(() => regs(id.ana) === 'entrada', 8000), 'y lee: entra Ana'); ok(await p.evaluate(() => sessionStorage.getItem('ca_accesos_otra')) === null || await hasta(() => p.evaluate(() => sessionStorage.getItem('ca_accesos_otra') === null), 5000), 'la cuenta de intentos vuelve a empezar'); await p.context().close();

    // ── 2) La página cortada a la mitad no da ningún error: tampoco abre ──
    const html = await (await fetch(LAL + 'accesos.html')).text(), corte = html.lastIndexOf('<script>');
    p = await abrir(p => una(p, '**/accesos.html*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html.slice(0, corte) })));
    ok(await hasta(() => aviso(p), 8000) && /no llegó completa/.test(await p.textContent('#falla-arranque')), 'cortada: «' + (await p.textContent('#falla-arranque').catch(() => '')).split('Detalle: ')[1] + '»');
    ok(await hasta(async () => !await aviso(p) && await p.evaluate(() => window.CA_ARRANQUE_OK === true), 9000), 'y también se vuelve a abrir sola'); await C.conCamara(p); await C.pasar(p, id.omar); ok(await hasta(() => regs(id.omar) === 'entrada', 8000), 'entra Omar'); await p.context().close();

    // ── 3) Con el sitio caído no se recarga (quedaría la pantalla de error del navegador); en cuanto contesta, sí ──
    let caido = false; p = await abrir(async p => { await p.route('**/accesos.html*', r => caido ? r.abort() : r.continue()); await una(p, '**/js/lector-qr.js*', r => { caido = true; return r.fulfill({ status: 503, body: '' }); }); });
    ok(await hasta(() => aviso(p), 6000), 'falla, y el sitio se cae'); await espera(5000); ok(p.veces === 1 && await aviso(p), 'mientras no contesta, se queda donde está');
    caido = false; ok(await hasta(async () => p.veces === 2 && !await aviso(p), 9000), 'en cuanto contesta se abre'); await p.context().close();

    // ── 4) Si alguien la está usando a como quedó, se espera; y si cerró el aviso, ya no se recarga ──
    p = await abrir(p => una(p, '**/js/lector-qr.js*', r => r.fulfill({ status: 503, body: '' })), 2500); await hasta(() => aviso(p), 6000);
    for (let i = 0; i < 6; i++) { await p.mouse.click(400, 1200); await espera(800); } ok(p.veces === 1, 'mientras la tocan no se recarga'); await p.click('#falla-arranque button'); await espera(4000); ok(p.veces === 1 && !await aviso(p), 'con el aviso cerrado, tampoco'); await p.context().close();

    // ── 5) La que abre bien, ni avisa ni se recarga; y sin sesión se va al inicio de sesión sin avisar nada ──
    p = await abrir(async () => {}); await C.conCamara(p); await espera(5000); ok(p.veces === 1 && !await aviso(p) && !p.errores.length, 'la que abre bien se queda quieta' + (p.errores.length ? ': ' + p.errores[0] : ''));
    await p.evaluate(() => localStorage.setItem('ca_lal_sesion', '{}')); await p.reload(); await p.waitForURL('**/login.html*'); ok(true, 'sin sesión, al inicio de sesión'); await p.context().close();

    // ── 6) La que sólo tardó (señal lenta) y sí llegó: el aviso se quita y no se vuelve a abrir con la cámara leyendo ──
    p = await abrir(p => una(p, '**/js/lector-qr.js*', async r => { await espera(5500); p.tardo = await aviso(p); return r.continue(); }), 5000, 2500);
    ok(p.tardo, 'tarda: se dice'); ok(await hasta(async () => !await aviso(p) && await p.evaluate(() => window.CA_ARRANQUE_OK === true), 9000), 'llegó: el aviso se quita solo');
    await C.conCamara(p); await espera(7000); ok(p.veces === 1 && !await aviso(p), 'y no se vuelve a abrir (' + p.veces + ' vez)'); await C.pasar(p, id.saul); ok(await hasta(() => regs(id.saul) === 'entrada', 8000), 'lee: entra Saúl'); await p.context().close();
  } catch (e) { C.fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
  await b.close(); console.log(C.fallas ? `\n${C.fallas} FALLAS` : '\nLa caseta que se abrió a medias: todo pasó'); process.exit(C.fallas ? 1 : 0);
})();
