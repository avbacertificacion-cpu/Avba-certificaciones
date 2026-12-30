// LAL: LA CASETA CON LA SEÑAL QUE SE CORTA A MEDIA CARGA, EL RELOJ MAL PUESTO Y EL WIFI SIN INTERNET (30/12/2026, cuidado 9). La tableta tiene su copia (sw-caseta.js):
//  1) la página llega cortada o se atora: abre con la copia, completa. 2) un programa no llega: si la copia es de esa misma versión, sale de ahí. 3) se publicó otra versión y un programa suyo no llega nunca: a la
//  segunda abre con la copia. 4) sin internet y con la fecha atrasada: se dice, quien tiene un documento vencido no entra, y lo que se registra no queda en otro año. 5) la sesión vencida con el wifi conectado
//  pero sin internet: se puede leer. 6) la memoria llena no se anota como «al día». Entre el navegador y la planta va un puente. La cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const http = require('http');
const C = require('./caseta_comun.js');
const { ok, espera, hasta, regs, sql, post, LAL: PLANTA } = C;
const PUERTO = 8796, PUENTE = PUERTO + 9, LAL = `http://localhost:${PUENTE}/controlaccesos-lal/`;
/* modo: 'bien' | 'caido' | 'corta' (la página, a la mitad y se corta) | 'atora' (a la mitad y se queda callada). programa: el que contesta 503. veces: cuántas veces falla (después, bien) */
const V = { modo: 'bien', programa: '', veces: 99, huella: 'aaaaaaaa1111', codigo: 'v1', paginas: 0 };
const puente = http.createServer((q, r) => {
  const ruta = q.url.split('?')[0].replace('/controlaccesos-lal/', '');
  if (V.modo === 'caido') { q.socket.destroy(); return; }
  if (ruta === 'publicado.json') { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ planta: 'lal', huella: V.huella })); return; }
  if (V.programa && ruta === V.programa && V.veces > 0) { V.veces--; r.writeHead(503); r.end(''); return; }
  const cab = { ...q.headers, host: 'localhost:' + PUERTO }; delete cab['accept-encoding'];
  const p = http.request({ host: 'localhost', port: PUERTO, path: q.url, method: q.method, headers: cab }, x => {
    const t = []; x.on('data', d => t.push(d)); x.on('end', () => {
      let c = Buffer.concat(t); const h = { ...x.headers }; delete h['transfer-encoding'];
      if (ruta === 'accesos.html') { c = Buffer.from(c.toString().replace('<head>', `<head><meta name="version-prueba" content="${V.codigo}">`)); if (q.headers['sec-fetch-mode'] === 'navigate' || q.headers['sec-fetch-dest'] === 'document') V.paginas++; }
      h['content-length'] = c.length;
      if (ruta === 'accesos.html' && /^(corta|atora)$/.test(V.modo) && V.veces > 0) { V.veces--; r.writeHead(200, h); r.write(c.subarray(0, c.length >> 1)); if (V.modo === 'corta') setTimeout(() => q.socket.destroy(), 300); return; }
      r.writeHead(x.statusCode, h); r.end(c);
    });
  });
  p.on('error', () => q.socket.destroy()); q.pipe(p);
});
(async () => {
  await new Promise(r => puente.listen(PUENTE, r)); const b = await chromium.launch();
  try {
    const id = await C.personas({ ana: 'Ana Sofía Lara Gil', omar: 'Omar Rivas Neri', saul: 'Saúl Ibarra Cano', irma: 'Irma Vega Cano', noe: 'Noé Tadeo Rangel Solís' });
    const v = await C.contratista('Lucía Prado Neri', 'PANL900101MDGRRC0'); const ayer = C.mx(-1440).slice(0, 10);
    sql(`UPDATE doc_tipos SET vigencia = 'V' WHERE nombre LIKE 'Identificación%'; UPDATE doc_documentos SET vence = '${ayer}' WHERE id = ${v.doc}`); await fetch(PLANTA + 'api/index.php?action=DOC_EMPRESA&id=' + sql('SELECT MAX(id) FROM doc_empresas'), { headers: { Authorization: 'Bearer tok-admin' } });
    const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', permissions: ['camera'] });
    await ctx.addInitScript(s => {
      if (!localStorage.getItem('ca_lal_sesion')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); localStorage.setItem('ca_lal_accesos_modo_equipo', '"A"'); }
      window.CA_FIJO_VUELVE_MS = 2500; window.CA_OTRA_MS = 1500;
      const dif = +localStorage.getItem('__dif') || 0; if (dif) { const R = Date; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + dif); } static now() { return R.now() + dif; } }; }
    }, C.sesion('punto1'));
    await ctx.addInitScript(C.camara); ctx.setDefaultTimeout(15000);
    const abrir = async () => { const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept()); await p.goto(LAL + 'accesos.html').catch(() => {}); return p; };
    const quien = p => p.evaluate(() => [(document.querySelector('meta[name=version-prueba]') || {}).content, window.CA_COPIA ? 'copia' : 'red', window.CA_ARRANQUE_OK === true, !!document.getElementById('falla-arranque')].join('|')).catch(() => '');
    const copia = p => p.evaluate(async () => (await caches.keys()).filter(n => n.startsWith('ca_lal_caseta-')).join());
    let p = await abrir(); await C.conCamara(p); ok(await hasta(async () => /aaaaaaaa1111/.test(await copia(p)), 20000), 'la tableta tiene su copia'); await p.close();

    // ── 1) La página que no llega completa ──
    for (const [modo, tope] of [['corta', 9], ['atora', 16]]) {
      V.modo = modo; V.veces = 1; const t0 = Date.now(); p = await abrir(); await C.conCamara(p); const s = (Date.now() - t0) / 1000;
      ok(await quien(p) === 'v1|copia|true|false' && s < tope, `la página ${modo === 'corta' ? 'se corta a la mitad' : 'se queda callada a la mitad'}: abre con la copia, completa, en ${s.toFixed(1)} s`); if (modo === 'corta') { await C.pasar(p, id.ana); ok(await hasta(() => regs(id.ana) === 'entrada', 9000), 'y lee: entra Ana'); } await p.close(); V.modo = 'bien';
    }
    // ── 2) Un programa que no llega, de la misma versión ──
    V.programa = 'js/lector-qr.js'; V.veces = 99; p = await abrir(); await C.conCamara(p); ok(await quien(p) === 'v1|red|true|false', 'un programa no llega nunca: sale de la copia, que es de esta misma versión, y no avisa nada'); await p.close();
    // ── 3) De otra versión: no se mezclan; a la segunda, con la copia ──
    V.codigo = 'v2'; V.huella = 'bbbbbbbb2222'; V.programa = ''; p = await ctx.newPage(); await p.route('**/publicado.json*', r => r.abort()); V.programa = 'js/lector-qr.js'; await p.goto(LAL + 'accesos.html').catch(() => {});
    ok(await hasta(async () => await quien(p) === 'v2|red|true|true', 9000), 'de una versión nueva, un programa no llega: se dice (no se pone el de la versión de antes)');
    ok(await hasta(async () => await quien(p) === 'v1|copia|true|false', 25000), 'a la segunda vez abre con la copia, completa: ' + await quien(p)); await C.conCamara(p); await C.pasar(p, id.omar); ok(await hasta(() => regs(id.omar) === 'entrada', 9000), 'y lee: entra Omar'); await p.close();
    V.programa = ''; V.codigo = 'v1'; V.huella = 'aaaaaaaa1111';

    // ── 4) Se quedó sin batería en un corte de luz: sin internet y con la fecha de fábrica ──
    p = await abrir(); await C.conCamara(p); let x = await C.pasar(p, v.carnet || v.codigo); ok(x.clase === 'rojo' && /VENCID/.test(x.texto), 'con la fecha bien, su identificación venció ayer: no entra'); await p.evaluate(() => localStorage.setItem('__dif', Date.parse('2021-01-01T10:00:00-06:00') - Date.now())); await p.close();
    V.modo = 'caido'; await ctx.setOffline(true); p = await abrir(); await C.conCamara(p);
    ok(await hasta(async () => /La hora de esta tableta está mal/.test(await C.txt(p, '#banda-reloj')) && await p.evaluate(() => !document.getElementById('banda-reloj').hidden), 9000), 'sin internet y en 2021: «' + (await C.txt(p, '#banda-reloj')).slice(0, 170) + '…»');
    x = await C.pasar(p, v.carnet || v.codigo); ok(x.clase === 'rojo' && /VENCID/.test(x.texto), 'quien tiene un documento vencido tampoco entra: ' + x.titulo); x = await C.pasar(p, id.saul); ok(x.clase === 'verde', 'Saúl, que está bien, sí'); await p.evaluate(() => localStorage.removeItem('__dif'));
    await C.espera(500); V.modo = 'bien'; await ctx.setOffline(false); ok(await hasta(() => regs(id.saul) === 'entrada', 30000) && sql(`SELECT LEFT(capturado, 10) FROM accesos_registros WHERE codigo = '${id.saul}'`) >= ayer, 'su entrada queda en el día en que llegó, no en 2021: ' + sql(`SELECT capturado FROM accesos_registros WHERE codigo = '${id.saul}'`)); await p.close();
    // Con internet y la hora 3 h atrás: se guarda la de la planta
    p = await abrir(); await p.evaluate(() => localStorage.setItem('__dif', -3 * 3600000)); await p.close(); p = await abrir(); await C.conCamara(p); await hasta(() => p.evaluate(() => !document.getElementById('banda-reloj').hidden), 15000); await C.pasar(p, id.noe); await hasta(() => regs(id.noe) === 'entrada', 9000);
    const dif = Math.abs(Date.parse(sql(`SELECT capturado FROM accesos_registros WHERE codigo = '${id.noe}'`).replace(' ', 'T') + '-06:00') - Date.now()) / 60000; ok(dif < 3, 'con la hora 3 h atrás se guarda la de la planta (a ' + dif.toFixed(1) + ' min)');
    const incs = () => +sql('SELECT COUNT(*) FROM accesos_incidencias'), n0 = incs(); x = await C.pasar(p, v.carnet || v.codigo); await hasta(() => incs() > n0, 9000);
    const di = Math.abs(Date.parse(sql('SELECT capturado FROM accesos_incidencias ORDER BY id DESC LIMIT 1').replace(' ', 'T') + '-06:00') - Date.now()) / 60000; ok(x.clase === 'rojo' && incs() === n0 + 1 && di < 3, 'y el intento de quien no puede entrar también (a ' + di.toFixed(1) + ' min)'); await p.evaluate(() => localStorage.removeItem('__dif')); await p.close();

    // ── 5) La memoria llena: la base nueva no cabe ──
    p = await abrir(); await C.conCamara(p); await espera(2500); await p.evaluate(() => { const de = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/padron/.test(k)) throw new Error('QuotaExceededError'); return de.call(this, k, v); }; localStorage.setItem('ca_lal_accesos_al_dia', '"2026-01-01 08:00"'); });
    await post('VETO_AGREGAR', 'tok-admin', { codigo: id.irma, motivo: 'Prueba' }); await post('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: sql("SELECT clave FROM base_empresas LIMIT 1"), nombre: 'Persona Que Cambia La Base', apto: 'SI', nota: '' });
    ok(await hasta(async () => /memoria de este equipo está llena/.test(await C.txt(p, '#toast')), 80000) && await p.evaluate(() => localStorage.getItem('ca_lal_accesos_al_dia')) === '"2026-01-01 08:00"', 'no cupo: se avisa y no se anota como «al día»'); await p.close();

    // ── 6) La sesión venció y el wifi está conectado, pero sin internet: se lee con la copia ──
    p = await abrir(); await C.conCamara(p); sql("DELETE FROM sesiones_usuario WHERE token = 'tok-punto1'"); await C.ensenar(p, id.saul); ok(await hasta(async () => !await C.camaraAbierta(p) && await p.isVisible('#banda-sesion'), 80000), 'la sesión se cerró justo cuando pasaba su QR: se cierra la cámara y se dice'); await C.ensenar(p, null); await espera(2500); ok(regs(id.saul) === 'entrada', 'y esa lectura no se registra (nadie vio el resultado): ' + regs(id.saul));
    const iniciar = async () => { for (const x of ['#btn-carril-auto', '#btn-fijo']) if (await p.isVisible(x)) { await p.click(x); return x; } throw new Error('no hay botón para iniciar'); }; await iniciar(); await espera(3800); ok(!await C.camaraAbierta(p), 'con internet hay que iniciar sesión'); V.modo = 'caido';
    await iniciar(); ok(await hasta(() => C.camaraAbierta(p), 12000), 'sin internet, aunque el wifi diga que hay línea, la cámara abre'); ok(!p.errores.length, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' · ') : ''));
  } catch (e) { C.fallas++; console.log('FALLA ' + e.stack); }
  finally { await b.close(); puente.close(); puente.closeAllConnections && puente.closeAllConnections(); }
  C.fin();
})();
