// Los permisos MUY visuales al escanear (CDU, regla tarjeta.permisosVisual). Pedido del usuario: «necesito que al escanear el QR
// aparezca en la pantalla iconos muy grandes de permiso, o sea, computadora, celular, pantalla, lo que tengan en un icono muy grande
// para que el personal detecte fácilmente si tiene permiso o no. En el ingreso no necesito información específica como series,
// modelos, nada de eso… Solo en el acceso necesito que sea muy visual».
//  1) El guardia con los botones (ENTRADA): la confirmación enseña un cuadro grande por clase de equipo (CELULAR, COMPUTADORA,
//     PANTALLA ×2) sin serie ni modelo; quien no tiene permisos, «SIN PERMISOS DE EQUIPOS»; «Última credencial leída», igual.
//  2) La tableta sola (lectura continua, pantalla completa): los mismos cuadros grandes, sin serie ni modelo, con su foto.
//  3) «Buscar persona» sigue con los detalles (serie, modelo). 4) ATC no tiene la regla.
// El permiso de MOCHILA (regla tarjeta.permisosExtra, sólo CDU; pedido del usuario: «Hay que agregar permiso de mochila»): el guardia
// lo da (no es electrónico), sale con su cuadro grande «MOCHILA» y en Personal y permisos; ATC no lo conoce.
// Contra las dos plantas (tests/referencia/plantas.sh). Personas, equipos y series inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/', CDU = B + 'controlaccesos-cdu/', ATC = B + 'controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const uid = () => 'pv-' + String(++n).padStart(6, '0');
const SERIES = /SERIE|ZX81|LT9P|MN4K|MN5Q|Galaxy|Latitude|ASUS|Acer/i;

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    const i = window.__cam.img;
    if (i) { const s = 280, cy = 930; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, cy - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, cy - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function equipo(b, s, vista) {
  const ctx = await b.newContext({ viewport: vista || { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const cuadros = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].map(x => {
  const r = (x.querySelector('svg') || x).getBoundingClientRect();
  return { clase: x.dataset.permiso || '', texto: x.textContent.replace(/\s+/g, ' ').trim(), icono: Math.round(r.height) };
}), sel);

(async () => {
  const b = await chromium.launch();
  try {
    for (const [codigo, nombre] of [['00311', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00312', 'LUCIA FERNANDA OCHOA MIRELES']])
      ok((await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'CONSTRUCTORA DEL NORTE' })).status === 'success', 'en la base de CDU: ' + nombre);
    for (const [tipos, detalle] of [['CELULAR', 'Celular Samsung Galaxy A56 · Serie ZX81'], ['COMPUTADORA', 'Laptop Dell Latitude 5530 · Serie LT9P'],
                                    ['OTRO', 'Monitor portátil ASUS ZenScreen · Serie MN4K'], ['OTRO', 'Monitor Acer 24 pulg. · Serie MN5Q']])
      ok((await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { uid: uid(), codigo: '00311', tipos, detalle })).status === 'success', '00311: permiso ' + detalle.split(' · ')[0]);
    // La mochila: el guardia la da en CDU (no es un dispositivo electrónico); en ATC el tipo no existe
    const jpg = execSync(`php -r '$i=imagecreatetruecolor(120,90); imagefill($i,0,0,imagecolorallocate($i,200,200,200)); ob_start(); imagejpeg($i,null,80); echo base64_encode(ob_get_clean());'`).toString();
    const fd = new FormData(); fd.append('action', 'PERMISO_AGREGAR'); fd.append('uid', uid()); fd.append('codigo', '00311'); fd.append('tipos', 'MOCHILA');
    fd.append('detalle', 'Mochila negra'); fd.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'pase.jpg');
    let r = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: fd })).json();
    ok(r.status === 'success' && /mochila/i.test(r.message || ''), 'CDU: el guardia da el permiso de mochila → ' + (r.message || JSON.stringify(r)));
    ok((await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00311', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' })).status === 'success', 'en la base de ATC: RAMIRO');
    r = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { uid: uid(), codigo: '00311', tipos: 'MOCHILA', detalle: 'Mochila negra' });
    ok(r.status === 'error', 'ATC: el tipo «mochila» no existe → ' + (r.message || ''));
    const listaCdu = await (await fetch(CDU + 'api/index.php?action=PADRON_LISTAR&q=311', { headers: { Authorization: 'Bearer tok-admin' } })).json();
    const listaAtc = await (await fetch(ATC + 'api/index.php?action=PADRON_LISTAR&q=311', { headers: { Authorization: 'Bearer tok-admin' } })).json();
    ok(listaCdu.tipos && listaCdu.tipos.MOCHILA && Object.keys(listaCdu.tipos).slice(-2).join() === 'MOCHILA,OTRO' && !(listaAtc.tipos || {}).MOCHILA,
       'los tipos de CDU traen MOCHILA (antes de «Otro»); los de ATC no: ' + Object.keys(listaAtc.tipos || {}).join(','));
    const reglas = await (await fetch(CDU + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    const reglasAtc = await (await fetch(ATC + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    ok(reglas.reglas && reglas.reglas.permisosVisual === true && !(reglasAtc.reglas || {}).permisosVisual, 'la regla permisosVisual es de CDU (ATC no la tiene)');

    // ── 1) El guardia con los botones ──
    const g = await equipo(b, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'PUNTO1', turno: 'D', llave_envio: llave('punto1') });
    await g.goto(CDU + 'accesos.html');
    await g.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.permisos && (x.permisos['311'] || []).length === 5; } catch (e) { return false; } }, null, { timeout: 15000 });
    await g.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    const leer = async id => {
      await g.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
      await g.click('.cap.ent'); await g.waitForSelector('#lqr:not([hidden])');
      await g.evaluate(u => window.__qr(u), svgQR(id));
      await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
      await g.evaluate(() => window.__qr(null));
      return (await g.textContent('#hecho')).replace(/\s+/g, ' ');
    };
    let t = await leer('AVBA-0311');
    let cs = await cuadros(g, '#hecho .pmv');
    ok(cs.map(x => x.clase).join(',') === 'CELULAR,COMPUTADORA,PANTALLA,MOCHILA', 'ENTRADA: un cuadro por clase de equipo → ' + cs.map(x => x.texto).join(' | '));
    ok(/PANTALLA/.test(cs[2] && cs[2].texto) && /×2/.test(cs[2].texto), '…los dos monitores salen como «PANTALLA ×2»');
    ok(cs.every(x => x.icono >= 100), '…con iconos muy grandes (' + cs.map(x => x.icono + ' px').join(', ') + ')');
    ok(!SERIES.test(t) && !(await g.$('#hecho .pms2')), '…sin serie, marca ni modelo (y sin los renglones de antes)');
    await g.screenshot({ path: __dirname + '/permisos_visual_entrada.png' });
    const ult = (await g.textContent('#ultima')).replace(/\s+/g, ' ');
    ok((await cuadros(g, '#ultima .pmv')).length === 4 && !SERIES.test(ult.replace(/Serie, modelo y fotos/, '')), '«Última credencial leída»: los mismos cuadros, sin serie ni modelo');
    t = await leer('AVBA-0312');
    ok(/SIN PERMISOS DE EQUIPOS/.test(t) && !(await g.$('#hecho .pmv')), 'quien no tiene permisos: «SIN PERMISOS DE EQUIPOS»');
    // «Agregar permiso»: el guardia ve «🎒 Mochila» y también los electrónicos (ya da todos los permisos: cdu_permisos_pantalla_test.js)
    await g.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await g.click('#btn-permiso'); await g.waitForSelector('#v-perm:not([hidden])');
    const visibles = await g.evaluate(() => [...document.querySelectorAll('#perm-tipos button')].filter(x => !x.hidden).map(x => x.dataset.v).join(','));
    ok(visibles === 'HERRAMIENTA,CELULAR,COMPUTADORA,RADIO,MOCHILA,OTRO', '«Agregar permiso» del guardia en CDU: ' + visibles);
    await g.click('#perm-cancelar');
    // «Buscar persona» sigue con los detalles
    await g.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await g.fill('#buscar-q', '311'); await g.click('#buscar-form button[type=submit]');
    await g.waitForSelector('#v-persona:not([hidden])'); await espera(1200);
    ok(/Serie ZX81/.test(await g.textContent('#v-persona')), '«Buscar persona» sigue enseñando los detalles (serie, modelo)');

    // Personal y permisos: la casilla «Mochila» en CDU (y en ATC no) y el permiso con su icono
    const adm = async (raiz, clave) => {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript(([s, k]) => { localStorage.setItem(k, JSON.stringify(s)); }, [{ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMIN' }, clave]);
      const pg = await ctx.newPage(); pg.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
      await pg.goto(raiz + 'personal.html'); await pg.waitForFunction(() => /RAMIRO/.test(document.body.textContent), null, { timeout: 10000 });
      return pg;
    };
    const pc = await adm(CDU, 'ca_cdu_sesion');
    ok(!(await pc.$eval('#pm-tipos [data-extra=MOCHILA]', x => x.hidden)) && /🎒 Permiso de mochila/.test(await pc.textContent('body')),
       'Personal y permisos (CDU): la casilla «Mochila» y el permiso «🎒 Permiso de mochila»');
    const pa = await adm(ATC, 'ca_sesion');
    ok(await pa.$eval('#pm-tipos [data-extra=MOCHILA]', x => x.hidden), 'Personal y permisos (ATC): sin la casilla «Mochila»');

    // ── 2) La tableta sola: la pantalla completa ──
    const ctxS = { token: 'tok-fijo.entrada', rol: 'ACCESOS', usuario: 'fijo.entrada', nombre: 'EQUIPO FIJO ENTRADA', turno: '', modo: 'E', llave_envio: llave('fijo.entrada') };
    const s = await equipo(b, ctxS, { width: 800, height: 1280 });
    await s.goto(CDU + 'accesos.html');
    await s.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    await s.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && (x.permisos['311'] || []).length === 5; } catch (e) { return false; } }, null, { timeout: 15000 });
    await espera(6500);                                                   // (lo que leyó el guardia no cuenta aquí, pero por si acaso)
    await s.evaluate(u => window.__qr(u), svgQR('AVBA-0311'));
    await s.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRADA/.test(x.textContent); }, null, { timeout: 10000 });
    const pt = (await s.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    cs = await cuadros(s, '#lqr .lqr-p-pm');
    ok(cs.map(x => x.texto.replace(/×\d+/, '').trim()).join(',') === 'CELULAR,COMPUTADORA,PANTALLA,MOCHILA' && /×2/.test(cs[2].texto),
       'la tableta sola: los cuadros grandes en la pantalla completa → ' + cs.map(x => x.texto).join(' | '));
    ok(cs.every(x => x.icono >= 90) && !SERIES.test(pt) && !(await s.$('#lqr .lqr-p-grande')), '…iconos muy grandes (' + cs.map(x => x.icono + ' px').join(', ') + '), sin serie ni modelo ni los emojis chicos de antes');
    const foto = await s.evaluate(() => { const f = document.querySelector('#lqr .lqr-p-foto'); return f ? f.getBoundingClientRect().height / innerHeight : 0; });
    ok(foto === 0 || foto >= 0.35, '…y su foto sigue grande (' + Math.round(foto * 100) + ' % del alto)');
    await s.screenshot({ path: __dirname + '/permisos_visual_tableta.png' });
    await s.evaluate(() => { window.__qr(null); const x = document.querySelector('#lqr .lqr-panel'); if (x && !x.hidden) x.click(); });
    await espera(1500);
    await s.evaluate(u => window.__qr(u), svgQR('AVBA-0312'));
    await s.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /LUCIA/.test(x.textContent); }, null, { timeout: 10000 });
    ok(/SIN PERMISOS DE EQUIPOS/.test(await s.textContent('#lqr .lqr-panel')), 'la tableta sola: quien no tiene permisos, «SIN PERMISOS DE EQUIPOS»');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
