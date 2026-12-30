// LAL: LA CASETA ABRE SIN INTERNET Y SE ENTERA SOLA DE LO QUE SE PUBLICA (sw-caseta.js y revisarVersion de accesos.html; cuidado 9).
// La base y la cola ya vivían en el equipo, pero la página no: con la tableta reiniciada en un corte de luz salía el error del navegador. Y una tableta que lleva
// días abierta no se enteraba de que se publicó un arreglo.
//  1) La copia: completa, con el prefijo de la planta, sin tocar las de otros y sin nada de api/. 2) Reiniciada sin internet: abre, lee el QR y sube al volver la
//  señal. 3) Con el sitio lento o con error: abre con la copia. 4) Una versión nueva: ni a media publicación ni con alguien enfrente; después se recarga sola, una
//  vez. 5) Nunca se quedan mezcladas dos versiones ni se guarda la página de una red que pide aceptar condiciones. 6) Quién no la usa.
// Entre el navegador y la planta va un puente que se puede apagar, hacer lento o cambiar de versión. La cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');
const C = require('./caseta_comun.js');
const { ok, post, espera, hasta, regs, svgQR, pasar } = C;
const PUERTO = 8796, PUENTE = PUERTO + 8, LAL = `http://localhost:${PUENTE}/controlaccesos-lal/`;

/* El puente: lo que pide el navegador, a la planta. modo: 'bien' | 'caido' (nadie contesta) | 'lento' (la página tarda) | 'falla' (503) | 'portal' (una red que pide aceptar condiciones).
   La versión es de mentiras: la huella de publicado.json, y con ella se marca la página y uno de sus programas para ver que nunca se mezclan */
const V = { modo: 'bien', huella: 'aaaaaaaa1111', codigo: 'v1', cambia: '' };
const puente = http.createServer((q, r) => {
  const ruta = q.url.split('?')[0].replace('/controlaccesos-lal/', '');
  if (V.modo === 'caido') { q.socket.destroy(); return; }
  if (V.modo === 'falla') { r.writeHead(503, { 'Content-Type': 'text/html' }); r.end('<html><body>Error del servidor</body></html>'); return; }
  if (V.modo === 'portal') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<html><body>Acepta las condiciones de esta red</body></html>'); return; }
  if (ruta === 'publicado.json') { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ planta: 'lal', huella: V.huella, commit: '', fecha: '' })); return; }
  const cab = { ...q.headers, host: 'localhost:' + PUERTO }; delete cab['accept-encoding'];
  const p = http.request({ host: 'localhost', port: PUERTO, path: q.url, method: q.method, headers: cab }, x => {
    const trozos = []; x.on('data', d => trozos.push(d)); x.on('end', () => {
      let c = Buffer.concat(trozos);
      if (ruta === 'accesos.html') c = Buffer.from(c.toString().replace('<head>', `<head><meta name="version-prueba" content="${V.codigo}">`));
      if (ruta === 'js/destinos.js') c = Buffer.from(c.toString() + `\nwindow.VERSION_PROGRAMA = '${V.codigo}';\n`);
      if (ruta === 'js/movil.js' && V.cambia) { V.huella = V.cambia; V.cambia = ''; }                // (se publica otra justo mientras se guarda la copia)
      const h = { ...x.headers }; delete h['content-length']; delete h['transfer-encoding'];
      if (/gzip/.test(q.headers['accept-encoding'] || '') && /html|javascript|css|wasm|json/.test(h['content-type'] || '')) { c = zlib.gzipSync(c); h['content-encoding'] = 'gzip'; h.vary = 'Accept-Encoding'; }      // (como el hosting)
      setTimeout(() => { r.writeHead(x.statusCode, h); r.end(c); }, V.modo === 'lento' && ruta === 'accesos.html' ? 9000 : 0);
    });
  });
  p.on('error', () => q.socket.destroy()); q.pipe(p);
});

async function navegador(b, { rol = 'ACCESOS', usuario = 'punto1', modo = 'A', mas = '' } = {}) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', permissions: ['camera'] });
  await ctx.addInitScript(([s, modo, mas]) => {
    if (!localStorage.getItem('ca_lal_sesion')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); if (modo) localStorage.setItem('ca_lal_accesos_modo_equipo', JSON.stringify(modo)); }
    window.CA_VERSION_MS = 3000; window.CA_SIN_USO_MS = 7000;                              // cada 3 s en lugar de 10 min; 7 s sin que nadie la use en lugar de 2 min
    if (mas) (0, eval)(mas);
  }, [C.sesion(usuario, rol), modo, mas]);
  await ctx.addInitScript(C.camara);
  return ctx;
}
async function abrir(ctx, pagina = 'accesos.html') {
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  p.cargas = 0; p.on('load', () => p.cargas++);
  if (pagina === 'login.html') await p.route(/\/api\/index\.php/, r => r.abort());       // (con la sesión guardada se iría sola a la caseta: así se queda en el inicio de sesión)
  await p.goto(LAL + pagina); return p;
}
const lista = C.conCamara;
/** Lo guardado: {nombre de la caché: [sus archivos]} */
const cajas = p => p.evaluate(async () => { const o = {}; for (const n of await caches.keys()) o[n] = (await (await caches.open(n)).keys()).map(r => { const u = new URL(r.url); return u.pathname.replace('/controlaccesos-lal/', '') + u.search; }).sort(); return o; });
const mias = async p => Object.keys(await cajas(p)).filter(n => n.startsWith('ca_lal_caseta-'));
const version = p => p.evaluate(() => [(document.querySelector('meta[name=version-prueba]') || {}).content, window.VERSION_PROGRAMA, window.CA_COPIA ? window.CA_COPIA.huella : ''].join('|'));

(async () => {
  await new Promise(r => puente.listen(PUENTE, r));
  const b = await chromium.launch();
  try {
    const id = await C.personas({ hector: 'HECTOR IVAN LUNA TREJO', gaby: 'GABRIELA SOTO ALDAPE', norma: 'NORMA ISELA TREVIÑO GARZA' });
    ok(Object.values(id).every(x => /^2\d{4}$/.test(x)), 'tres personas en la base: ' + Object.values(id).join(', '));

    // ══ 1) La copia ══
    const ctx = await navegador(b);
    let p = await abrir(ctx, 'login.html'); await p.evaluate(async () => { const c = await caches.open('sistema-principal-v7'); await c.put('/index.php', new Response('del Sistema de Gestión')); const d = await caches.open('ca_cdu_caseta-otra'); await d.put('/x', new Response('de otra planta')); });
    ok(!(await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)), 'el inicio de sesión no registra nada'); await p.close();
    p = await abrir(ctx); await lista(p);
    ok(await hasta(async () => (await mias(p)).length === 1, 20000), 'al abrir la caseta se guarda su copia: ' + (await mias(p)).join(', '));
    const reg = await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(r => [new URL(r.scope).pathname, new URL(r.active.scriptURL).pathname]));
    ok(JSON.stringify(reg) === JSON.stringify([['/controlaccesos-lal/', '/controlaccesos-lal/sw-caseta.js']]), 'sólo en la carpeta de la planta: ' + JSON.stringify(reg));
    let c = await cajas(p), mia = (await mias(p))[0], arch = c[mia];
    const html = fs.readFileSync('accesos.html', 'utf8'), pide = [...new Set([...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="((?:js|css|assets)\/[^"]+)"/g)].map(m => m[1]))];
    const qr = fs.readdirSync('js/qr').filter(f => !/^LICENSE/.test(f)).map(f => 'js/qr/' + f);
    ok(mia.startsWith('ca_lal_caseta-aaaaaaaa1111-') && pide.length > 10 && [...pide, ...qr, 'accesos.html'].every(f => arch.includes(f)), `trae la página y lo que carga: ${pide.length} archivos y el lector de QR completo (${qr.length})`);
    ok(arch.length === new Set([...pide, ...qr]).size + 2 && !arch.some(f => /api\/|descargar|\.php|token/.test(f)), 'y nada más: ni api/, ni archivos de personas, ni la sesión');
    ok(JSON.stringify(c['sistema-principal-v7']) === '["/index.php"]' && !!c['ca_cdu_caseta-otra'], 'las del Sistema de Gestión y de otra planta siguen ahí');

    // ══ 2) Se reinicia la tableta sin internet ══
    let x = await pasar(p, id.hector); ok(x.clase === 'verde' && await hasta(() => regs(id.hector) === 'entrada'), 'con internet, Héctor entra');
    const t1 = Date.now(); ok(await hasta(async () => await p.isHidden('#chip-cola') || /\b0 por enviar/.test(await p.textContent('#chip-cola')), 15000), `y la tableta lo sabe ${Date.now() - t1} ms después: ya no le queda por enviar`);      // (si se apaga antes de la respuesta, lo manda otra vez: el servidor lo reconoce)
    await p.close(); V.modo = 'caido'; await ctx.setOffline(true);
    let t0 = Date.now(); p = await abrir(ctx); await lista(p);
    ok(true, `sin internet la caseta abre sola y con la cámara (${((Date.now() - t0) / 1000).toFixed(1)} s)`); await C.foto(p, 'sin_internet_abre');
    ok(await version(p) === 'v1|v1|aaaaaaaa1111', 'es la copia, y la página lo sabe: ' + await version(p));
    ok(await hasta(() => p.evaluate(() => window.CA_LECTOR_QR.motor().motor === 'zxing'), 15000), 'con el lector rápido (ZXing) también guardado');
    x = await pasar(p, id.gaby); ok(x.clase === 'verde' && /GABRIELA/.test(x.texto) && /Sin internet: datos de la copia de este equipo \(al día a las \d\d:\d\d\)/.test(x.texto), 'lee el QR y sabe quién es: ' + x.texto);
    ok(regs(id.gaby) === '' && await hasta(async () => /1 por enviar/.test(await p.textContent('#chip-cola')), 3000) && !p.errores.length, 'queda por enviar, sin errores: ' + await p.textContent('#chip-cola') + p.errores.join(' · '));
    ok(await p.evaluate(() => fetch('api/index.php?action=APP_ANUNCIADA').then(() => 'contestó', () => 'no hay')) === 'no hay', 'lo de api/ nunca sale de la copia');
    const otra = await ctx.newPage(); let sale = ''; await otra.goto(LAL + 'login.html').catch(e => { sale = e.message; }); ok(/ERR_/.test(sale), 'ni las otras páginas: el inicio de sesión sin internet da el error de siempre'); await otra.close();
    V.modo = 'bien'; await ctx.setOffline(false);
    ok(await hasta(() => regs(id.gaby) === 'entrada', 25000), 'vuelve la señal y sube sola');

    // ══ 3) El sitio lento, y con error ══
    await p.close(); V.modo = 'lento'; t0 = Date.now(); p = await abrir(ctx); let s = (Date.now() - t0) / 1000;
    ok(/^v1\|v1\|aaaaaaaa1111$/.test(await version(p)) && s > 3.5 && s < 8, `la página tarda 9 s: a los 4 abre con la copia (${s.toFixed(1)} s)`);
    await p.close(); V.modo = 'falla'; p = await abrir(ctx);
    ok(await version(p) === 'v1|v1|aaaaaaaa1111', 'el servidor contesta 503: la copia');
    await p.close(); V.modo = 'bien'; p = await abrir(ctx); await lista(p);
    ok(await version(p) === 'v1|v1|', 'con el sitio bien, siempre lo del sitio');

    // ══ 4) Se publica otra versión con la caseta abierta ══
    await espera(3500); const antes = p.cargas; V.huella = 'en camino'; V.codigo = 'v2'; await espera(11000);
    ok(p.cargas === antes && (await mias(p))[0] === mia, 'a media publicación («en camino») ni se recarga ni guarda nada');
    await p.evaluate(u => window.__qr(u), svgQR(id.norma)); V.huella = 'bbbbbbbb2222'; await espera(3200); await p.evaluate(u => window.__qr(u), svgQR(id.gaby)); await espera(3200);
    ok(p.cargas === antes && regs(id.norma) === 'entrada' && regs(id.gaby) === 'entrada,salida', 'con gente pasando su QR no se recarga');
    await p.evaluate(() => window.__qr(null));
    ok(await hasta(async () => p.cargas === antes + 1 && await version(p) === 'v2|v2|', 25000), 'sin nadie enfrente se recarga sola y ya es la nueva: ' + await version(p));
    await lista(p); ok(true, 'y la cámara vuelve a abrirse sola');
    ok(await hasta(async () => { const m = await mias(p); return m.length === 1 && m[0].startsWith('ca_lal_caseta-bbbbbbbb2222-'); }, 15000), 'la copia también es la nueva, y la de antes ya no está: ' + (await mias(p)).join(', '));
    await espera(12000); ok(p.cargas === antes + 1, 'una sola vez');
    // Si por algo la página siguiera siendo la de antes, no se queda dando vueltas
    await p.evaluate(() => localStorage.setItem('ca_accesos_recarga', JSON.stringify({ v: 'cccccccc3333', n: 3, t: Date.now() - 86400000 }))); V.huella = 'cccccccc3333'; await espera(7000);
    ok(p.cargas === antes + 1, 'por la misma versión, a lo más tres recargas');
    await p.evaluate(() => localStorage.setItem('ca_accesos_recarga', JSON.stringify({ v: 'cccccccc3333', n: 1, t: Date.now() - 600000 }))); await espera(5000);
    ok(p.cargas === antes + 1, 'y con media hora entre una y otra');
    const hoy = C.mx(0).slice(0, 10); await p.evaluate(d => localStorage.setItem('ca_accesos_recarga', JSON.stringify({ v: 'otra', n: 1, t: 0, d, k: 12 })), hoy); await espera(5000);
    ok(p.cargas === antes + 1, 'ni más de 12 en un día, aunque el sitio cambiara de versión a cada rato');
    // Con la pantalla apagada, tampoco; ni con algo por enviar
    await p.evaluate(() => localStorage.removeItem('ca_accesos_recarga')); V.huella = 'bbbbbbbb2222'; await espera(4000);
    await p.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })); V.huella = 'dddddddd4444'; V.codigo = 'v4'; await espera(12000);
    ok(p.cargas === antes + 1, 'con la pantalla apagada no se recarga');
    await ctx.route(/api\/index\.php$/, r => r.abort()); x = await pasar(p, id.norma); await p.evaluate(() => { window.__qr(null); delete document.hidden; }); await espera(12000);
    ok(p.cargas === antes + 1 && /por enviar/.test(await p.textContent('#chip-cola')), 'con un registro por enviar no se recarga');
    await ctx.unroute(/api\/index\.php$/);
    ok(await hasta(async () => p.cargas === antes + 2 && regs(id.norma) === 'entrada,salida', 40000), 'en cuanto sube, sí');

    // ══ 5) Nunca una copia a medias ══
    await lista(p); await hasta(async () => (await mias(p))[0].startsWith('ca_lal_caseta-dddddddd4444-'), 15000); const buena = (await mias(p))[0];
    V.huella = 'eeeeeeee5555'; V.codigo = 'v5'; V.cambia = 'ffffffff6666'; await p.evaluate(() => localStorage.setItem('ca_accesos_recarga', JSON.stringify({ v: 'ffffffff6666', n: 3, t: 0 })));
    ok(await hasta(() => V.cambia === '', 10000), '(se publica otra justo mientras se guarda)');
    ok(!(await mias(p)).some(n => /eeeeeeee5555/.test(n)), 'esa copia no se queda: la página de una versión con los programas de otra');
    ok(await hasta(async () => { const m = await mias(p); return m.length === 1 && /ffffffff6666/.test(m[0]) && m[0] !== buena; }, 12000), 'a la siguiente vuelta se guarda completa la última');
    const ultima = (await mias(p))[0]; V.modo = 'portal'; await espera(7000); V.modo = 'caido'; await p.close(); p = await abrir(ctx);
    ok((await mias(p))[0] === ultima && await version(p) === 'v5|v5|ffffffff6666', 'una red que pide aceptar condiciones no la cambia por su página: ' + await version(p));
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await p.close(); V.modo = 'bien';

    // ══ 6) Quién no la usa ══
    for (const [que, op] of [['Administración AVBA', { rol: 'ADMIN', usuario: 'admin', modo: '' }], ['el área de pruebas', { mas: 'window.CA_AREA = { pedir: function () {} };' }], ['la app', { mas: "Object.defineProperty(window, 'Capacitor', { value: { isNativePlatform: function () { return true; } } });" }]]) {
      const k = await navegador(b, op), q = await abrir(k); await espera(8000);
      ok(!(await q.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)), que + ' no la registra'); await k.close();
    }
  } catch (e) { C.fallas++; console.log('FALLA ' + e.stack); }
  finally { await b.close(); puente.close(); puente.closeAllConnections && puente.closeAllConnections(); }
  C.fin();
})();
