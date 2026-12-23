// La BASE LOCAL del equipo (js/base-local.js): al iniciar sesión el equipo baja la base del personal, los avisos y las
// fotografías; después la caseta consulta todo SIN internet: nombres, permisos con sus fotos, observaciones, incidencias,
// vetos y la fotografía de la persona. Pedido del usuario: «al iniciar sesión se debe descargar una base de datos local para
// que las consultas sean rápidas y no dependamos del internet». Personas e IDs inventados.
// La base local es sólo de la planta que la tiene (regla tarjeta.baseLocal de api/plantas/cdu.json): esta prueba va contra CDU
// (tests/referencia/plantas.sh), con su lector de QR en la página y la cámara simulada.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/controlaccesos-cdu/';
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const post = async (accion, tok, payload = {}) => (await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                    body: JSON.stringify({ action: accion, payload }) })).json();
// Fotos JPEG inventadas (cuadros de color), como las que manda la cola del teléfono
const jpg = (r, g, b) => Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,${r},${g},${b})); imagefilledellipse($i,120,140,120,160,imagecolorallocate($i,230,190,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const form = async (tok, campos, archivos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  for (const [k, [buf, nombre]] of Object.entries(archivos)) fd.append(k, new Blob([buf], { type: 'image/jpeg' }), nombre);
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { for (let t = 0; t < ms; t += 200) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };

/* La cámara del equipo, simulada: un lienzo con el QR que «enseña» la persona (el lector de QR de la página de CDU) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 1280, 720);
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/* Un teléfono de la caseta de CDU (con la sesión como la deja login.html: con el prefijo de la planta) */
async function equipo(b, sesion) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(camara);
  if (sesion) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => d.accept());
  return { ctx, p };
}
async function entrar(p, usuario) {
  await p.goto(B + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', 'prueba-local');
  await p.click('#b-login');
}
/** Lo que tiene el equipo: la base, los avisos y las fotos (IndexedDB ca_base) */
const lo_del_equipo = p => p.evaluate(async () => {
  const j = k => JSON.parse(localStorage.getItem(k) || '{}');
  const pad = j('ca_padron'), fi = j('ca_accesos_fichas'), ob = j('ca_accesos_obs'), mv = j('ca_accesos_movs');
  const claves = await new Promise(ok => {
    const r = indexedDB.open('ca_base');
    r.onsuccess = () => { try { const t = r.result.transaction('fotos').objectStore('fotos').getAllKeys(); t.onsuccess = () => ok(t.result.sort()); t.onerror = () => ok([]); } catch (e) { ok([]); } };
    r.onerror = () => ok([]);
  });
  return { total: pad.total || 0, permisos: Object.keys(pad.permisos || {}), fotos: fi.fotos || {}, vetos: (fi.vetos || []).length, inc: (fi.inc || []).length,
           obs: (ob.lista || []).length, movs: !!mv.sinc, estado: j('ca_base_estado'), claves };
});
/** Lee el QR de una credencial con un botón (ENTRADA o SALIDA) y regresa la confirmación grande (sus fotos: la de la persona y las
    de sus permisos; la de la credencial, que se queda en el equipo, aparte) */
async function leer(p, codigo, boton) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (h && !h.hidden) h.click(); });
  await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
  await p.click('.cap.' + boton);
  await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  await p.waitForTimeout(400);
  return p.evaluate(() => {
    const h = document.getElementById('hecho');
    return { texto: h.innerText.replace(/\s+/g, ' '), clase: h.className,
             imgs: [...h.querySelectorAll('img:not([alt="Foto de la credencial"])')].map(i => ({ blob: i.src.startsWith('blob:'), carga: i.complete && i.naturalWidth > 0 })) };
  });
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de la planta (inventada): una persona con fotografía, otra con un permiso (foto del pase y del equipo) y una
    //    incidencia, otra vetada y con una observación ──
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'SERVICIOS DEL BAJIO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00555', nombre: 'PEDRO VEGA CRUZ', empresa: 'MONTAJES DEL GOLFO' });
    let r = await form('tok-punto1', { action: 'PERSONA_FOTO', uid: uid('fp'), codigo: '00287', capturado: `${hoy} 06:10:00` }, { foto: [jpg(90, 120, 160), 'foto.jpg'] });
    ok(r.status === 'success' && r.id, 'la fotografía de 00287 está en el servidor');
    const idFoto = r.id;
    r = await form('tok-admin', { action: 'PERMISO_AGREGAR', codigo: '00412', tipos: 'CELULAR', detalle: 'Celular Samsung A54', uid: uid('perm') },
                   { foto: [jpg(200, 200, 90), 'pase.jpg'], foto_equipo: [jpg(40, 160, 90), 'equipo.jpg'] });
    ok(r.status === 'success' && r.id, 'permiso de 00412 con la foto del pase y la del equipo');
    const idPerm = r.id;
    r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: `${hoy} 05:50:00`, lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });
    ok(r.status === 'success', 'incidencia de 00412');
    r = await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), capturado: `${hoy} 05:55:00`, origen: 'tarjeta', codigo: '00555', articulos: ['CADENA'], comentario: 'Cadena de oro' });
    ok(r.status === 'success', 'observación de 00555');
    r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00555', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', 'veto de 00555');

    // ── 1) El guardia inicia sesión: el equipo baja la base local antes de entrar, con su avance a la vista ──
    let { ctx, p } = await equipo(b);
    await p.route('**/descargar.php**', async ruta => { await espera(1200); await ruta.continue(); });   // fotos lentas: se ve el avance
    await entrar(p, 'punto1');
    ok(await hasta(() => p.isVisible('#ca-base'), 5000), 'al iniciar sesión sale «Preparando este equipo»');
    ok(await hasta(async () => /3 personas · 1 permiso/.test(await p.textContent('#cab-base')), 8000), 'base del personal: «' + (await p.textContent('#cab-base .det')) + '»');
    ok(await hasta(async () => /1 observación · 1 incidencia · 1 persona vetada/.test(await p.textContent('#cab-avisos')), 8000), 'avisos: «' + (await p.textContent('#cab-avisos .det')) + '»');
    ok(await hasta(async () => /de 3…/.test(await p.textContent('#cab-fotos .det')), 8000), 'fotografías: con su avance «' + (await p.textContent('#cab-fotos .det')) + '»');
    ok(!(await p.isDisabled('#cab-seguir')), 'con la base y los avisos ya se puede continuar (las fotos siguen bajando solas)');
    await p.screenshot({ path: D + 'base_local_login.png' });
    await p.waitForURL(/accesos\.html$/, { timeout: 20000 });
    ok(true, 'al terminar entra solo a la caseta');
    await p.unroute('**/descargar.php**');
    await p.waitForTimeout(1500);
    let e = await lo_del_equipo(p);
    ok(e.total === 3 && e.permisos.includes('412'), 'en el equipo: la base (3 personas) con los permisos');
    ok(e.fotos['287'] === idFoto && e.vetos === 1 && e.inc === 1 && e.obs === 1 && e.movs, 'en el equipo: quién tiene foto, el veto, la incidencia, la observación y lo último de cada quien');
    ok(JSON.stringify(e.claves) === JSON.stringify(['p:' + idFoto, 'pe:' + idPerm, 'pf:' + idPerm].sort()), 'en el equipo: las 3 fotografías (la persona, el pase y el equipo): ' + e.claves.join(', '));
    ok(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(e.estado.cuando || '') && e.estado.personas === 3, 'queda anotado cuándo se bajó la base: ' + e.estado.cuando);
    ok(await hasta(async () => /En este equipo \(sirve sin internet\): 3 personas · 3 fotografías/.test(await p.textContent('#base-local-txt')), 6000),
       'la caseta dice qué tiene el equipo: «' + (await p.textContent('#base-local-txt')) + '»');

    // ── 2) Sin internet: la caseta consulta todo en el equipo ──
    await ctx.setOffline(true);
    let h = await leer(p, '00287', 'ent');
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto), 'sin internet: el nombre de la base');
    ok(h.imgs.length && h.imgs.every(i => i.blob && i.carga), 'sin internet: su fotografía sale del equipo (y se ve)');
    h = await leer(p, '00412', 'ent');
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(h.texto) && /TIENE UNA INCIDENCIA/.test(h.texto) && /morado/.test(h.clase), 'sin internet: su incidencia (en la entrada, en morado: con la copia del equipo)');
    // Al escanear, en CDU, sus permisos son iconos muy grandes, sin serie ni fotos (regla permisosVisual); las fotos del pase y del
    // equipo están en el equipo y se ven en «Buscar persona»
    ok(/CELULAR/.test(h.texto) && await p.$('#hecho .pmv[data-permiso=CELULAR]'), 'sin internet: su permiso de celular, con su icono grande');
    await p.evaluate(() => { const x = document.getElementById('hecho'); if (x && !x.hidden) x.click(); });
    await p.fill('#buscar-q', '412'); await p.click('#buscar-form button[type=submit]');
    let ult = [];
    await hasta(async () => (ult = await p.evaluate(() => [...document.querySelectorAll('#v-persona img[data-foto-permiso], #v-persona img[data-foto-equipo]')]
      .map(i => ({ blob: i.src.startsWith('blob:'), carga: i.complete && i.naturalWidth > 0 })))).length >= 2 && ult.every(i => i.carga), 6000);
    ok(ult.length >= 2 && ult.every(i => i.blob && i.carga), 'sin internet: «Buscar persona» enseña la foto del pase y la del equipo, del equipo (' + ult.length + ')');
    await p.evaluate(() => { const v = document.getElementById('v-persona'); if (v && !v.hidden) document.getElementById('per-cerrar').click(); });
    h = await leer(p, '00555', 'ent');
    ok(/ACCESO NEGADO/.test(h.texto) && /Agresión a un guardia/.test(h.texto), 'sin internet: la persona vetada, «ACCESO NEGADO»');
    await p.evaluate(() => { const x = document.getElementById('hecho'); if (x && !x.hidden) x.click(); });
    h = await leer(p, '00555', 'sal');
    ok(/OBSERVACIÓN/.test(h.texto) && /Cadena de oro/.test(h.texto), 'sin internet: su observación');
    await p.evaluate(() => { const x = document.getElementById('hecho'); if (x && !x.hidden) x.click(); });
    await p.fill('#buscar-q', 'RAMIRO'); await p.click('#buscar-form button[type=submit]');
    ok(await hasta(() => p.evaluate(() => { const i = document.querySelector('#per-ficha img.foto'); return !!i && i.src.startsWith('blob:') && i.complete && i.naturalWidth > 0; }), 6000),
       'sin internet: «Buscar persona» enseña su fotografía del equipo');
    await p.screenshot({ path: D + 'base_local_sin_internet.png' });
    ok(!p.errores.length, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.setOffline(false);

    // ── 3) Otra cuenta en el MISMO equipo: sólo baja lo que cambió (las fotos ya están) ──
    const pedidas = [];
    p.on('request', q => { if (/descargar\.php/.test(q.url())) pedidas.push(q.url()); });
    await p.evaluate(() => localStorage.removeItem('ca_sesion'));
    await entrar(p, 'punto2');
    await p.waitForURL(/accesos\.html$/, { timeout: 20000 });
    ok(!pedidas.length, 'otra cuenta en el mismo equipo: no vuelve a bajar las fotos que ya tiene (' + pedidas.length + ' pedidas)');
    // Una foto nueva en la planta: la caseta la baja sola (con la consulta de cada minuto)
    r = await form('tok-punto2', { action: 'PERSONA_FOTO', uid: uid('fp'), codigo: '00412', capturado: `${hoy} 06:20:00` }, { foto: [jpg(160, 60, 60), 'foto.jpg'] });
    const idFoto2 = r.id;
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(async () => (await lo_del_equipo(p)).claves.includes('p:' + idFoto2), 12000), 'una fotografía nueva en la planta: la caseta la baja sola');
    await ctx.close();

    // ── 4) Administración y la planta: también; el servicio médico baja sólo la base; el cliente, nada ──
    ({ ctx, p } = await equipo(b));
    await entrar(p, 'admin');
    ok(await hasta(() => p.isVisible('#ca-base'), 5000), 'Administración: «Preparando este equipo»');
    await p.waitForURL(/index\.html$/, { timeout: 20000 });
    await p.waitForTimeout(800);
    e = await lo_del_equipo(p);
    ok(e.total === 3 && e.claves.length === 4, 'Administración: la base y las 4 fotografías en el equipo (' + e.claves.length + ')');
    ok(!p.errores.length, 'sin errores (Administración)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
    ({ ctx, p } = await equipo(b));
    await entrar(p, 'medico');
    ok(await hasta(() => p.isVisible('#ca-base'), 5000), 'servicio médico: «Preparando este equipo»');
    ok(await p.isHidden('#cab-avisos').catch(() => true) && await p.isHidden('#cab-fotos').catch(() => true), 'servicio médico: sólo la base del personal (sin avisos ni fotos)');
    await p.waitForURL(/medico\.html$/, { timeout: 20000 });
    e = await lo_del_equipo(p);
    ok(e.total === 3 && !e.claves.length, 'servicio médico: la base en el equipo, sin fotos');
    await ctx.close();
    ({ ctx, p } = await equipo(b));
    await entrar(p, 'cliente');
    await p.waitForURL(/tablero\.html$/, { timeout: 10000 });
    e = await lo_del_equipo(p);
    ok(!e.total, 'el cliente entra directo al tablero, sin bajar la base del personal');
    await ctx.close();

    // ── 5) Desde la otra planta (?base=1): la base se baja en la primera página y la página se abre de nuevo ──
    ({ ctx, p } = await equipo(b, { token: 'tok-punto3', rol: 'ACCESOS', usuario: 'punto3', nombre: 'PUNTO3' }));
    await p.goto(B + 'accesos.html?base=1');
    ok(await hasta(() => p.isVisible('#ca-base'), 5000), '?base=1: «Preparando este equipo» en la caseta');
    ok(await hasta(async () => !/base=1/.test(p.url()) && !(await p.isVisible('#ca-base')), 20000), '?base=1: al terminar, la caseta sin el aviso (' + p.url().replace(B, '') + ')');
    e = await lo_del_equipo(p);
    ok(e.total === 3 && e.claves.length === 4, '?base=1: la base y las fotos en el equipo');
    ok(!p.errores.length, 'sin errores (?base=1)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ── 6) Sin conexión al bajar: se dice y se puede seguir con la copia que ya tenía ──
    ({ ctx, p } = await equipo(b));
    const esBase = u => u.searchParams.get('action') === 'PADRON_CAJA';
    await p.route(esBase, ruta => ruta.abort());
    await entrar(p, 'punto4');
    ok(await hasta(async () => !(await p.isHidden('#cab-err')) && /No se pudo descargar/.test(await p.textContent('#cab-err')), 8000), 'si no se puede bajar: lo dice («' + ((await p.textContent('#cab-err').catch(() => '')) || '').replace(/\s+/g, ' ') + '»)');
    ok(/Continuar sin la base/.test(await p.textContent('#cab-seguir')) && await p.isVisible('#cab-otra'), 'y deja reintentar o continuar');
    await p.unroute(esBase);
    await p.click('#cab-otra');
    await p.waitForURL(/accesos\.html$/, { timeout: 20000 });
    ok(true, '«Reintentar» con conexión: baja la base y entra');
    await ctx.close();

    // ── 7) Fallan los avisos mientras la base sigue bajando: cada paso dice lo suyo y el error sale cuando ya no baja nada ──
    ({ ctx, p } = await equipo(b));
    const esAvisos = u => u.searchParams.get('action') === 'ACCESOS_ALERTAS_16H';
    await p.route(esBase, async ruta => { await espera(1500); await ruta.continue(); });
    await p.route(esAvisos, ruta => ruta.abort());
    await entrar(p, 'punto4');
    ok(await hasta(async () => !(await p.isHidden('#cab-err')), 10000), 'fallan los avisos (la base todavía bajando): lo dice');
    const clases = await p.evaluate(() => ['cab-base', 'cab-avisos', 'cab-fotos'].map(id => (document.getElementById(id) || {}).className));
    ok(clases[0] === 'hecho' && clases[1] === 'mal' && !clases[2], 'cada paso dice lo suyo: la base bajó, los avisos no, y las fotos esperan (' + clases.join(', ') + ')');
    ok(/Continuar con la copia del equipo/.test(await p.textContent('#cab-seguir')), 'con la base ya en el equipo: «Continuar con la copia del equipo»');
    await p.unroute(esAvisos);
    await p.route(esAvisos, async ruta => { await espera(1500); await ruta.continue(); });
    await p.click('#cab-otra');
    ok(await hasta(async () => (await p.textContent('#cab-seguir')) === 'Continuar' && await p.isDisabled('#cab-seguir') && await p.isHidden('#cab-err'), 3000),
       '«Reintentar»: se quita el error y el botón vuelve a «Continuar» mientras baja');
    await p.waitForURL(/accesos\.html$/, { timeout: 20000 });
    ok(true, '«Reintentar» con conexión: baja los avisos y entra');
    ok(!p.errores.length, 'sin errores (reintentar)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await p.waitForTimeout(3000);

    // ── 8) Un equipo nuevo con muchas fotos: a lo más 6 o 7 por segundo (el hosting acepta 20 conexiones nuevas por segundo entre todos) ──
    const horas = [], UNA = jpg(30, 90, 160);
    await p.route('**/descargar.php**', ruta => { horas.push(Date.now()); return ruta.fulfill({ status: 200, contentType: 'image/jpeg', body: UNA }); });
    const r8 = await p.evaluate(async () => {
      const f = JSON.parse(localStorage.getItem('ca_cdu_accesos_fichas') || '{}'); f.fotos = f.fotos || {};
      for (let i = 0; i < 30; i++) f.fotos['8' + String(i).padStart(3, '0')] = 900000 + i;
      localStorage.setItem('ca_cdu_accesos_fichas', JSON.stringify(f));
      const e = await CA_BASE.sincronizarFotos();
      return { bajando: e.bajando, fotos: e.fotos };
    });
    const nuevas = horas.slice(-30), porSegundo = Math.max(...nuevas.map(t => nuevas.filter(x => x >= t && x < t + 1000).length));
    ok(horas.length >= 30 && r8.fotos >= 30 && porSegundo <= 8, `30 fotos nuevas: bajan todas (${r8.fotos} en el equipo), a lo más ${porSegundo} por segundo`);
    await p.unroute('**/descargar.php**');
    ok(!p.errores.length, 'sin errores (muchas fotos)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
