// Días omitidos y las fotografías de personas, en pantalla (CDU: la ficha de cada persona es sólo suya). Pedido del usuario: «al
// omitir el día también se omitan todas las fotografías que se tomaron… omitir toda la información del día de hoy tanto el turno de
// la noche como el turno de día, para retomar en el turno de mañana con todo limpio». Con la cámara simulada (getUserMedia entrega
// un lienzo con el QR) y dos equipos: la caseta (un teléfono) y Administración (la computadora, omitidos.html). Personas inventadas.
//  1) 287 tiene una foto de HOY (pruebas): la caseta la enseña; su lista del turno enseña la ENTRADA con la foto de la lectura.
//  2) Administración omite hoy con «Todo el día y el turno de noche de hoy»: la revisión dice la foto y que lo que se registre hasta
//     mañana a las 05:30 tampoco cuenta; «Omitidos ahora» dice «Sigue omitiendo».
//  3) La caseta se entera en su consulta de cada minuto: a 287 le vuelve a pedir la foto («Primera vez»); la de 412 (de ayer) sigue.
//     Su lista ya no enseña lo de hoy (ni la foto de cada lectura), «¿tiene entrada?» y «Buscar persona» tampoco lo cuentan, y una
//     SALIDA de esta noche (dentro del periodo) no sale ni en la caseta que la registró (pedido del usuario: «yo ingresé con varias
//     credenciales el día de hoy y aparezco en varios ingresos con mi fotografía»).
//  4) Una foto que se toma esta noche (dentro del periodo) no se queda: el aviso lo dice y la próxima vez se le vuelve a pedir.
//  5) «Volver a contar»: la última foto de 287 se vuelve a enseñar y la lista vuelve a enseñar lo de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(CDU + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const ayer = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,120,90,60)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const subirFoto = async (uid, codigo, capturado) => {
  const fd = new FormData();
  fd.append('uid', uid); fd.append('codigo', codigo); fd.append('capturado', capturado); fd.append('action', 'PERSONA_FOTO');
  fd.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'foto.jpg');
  return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json();
};

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#e8c2a0'; g.beginPath(); g.ellipse(640, 330, 150, 200, 0, 0, Math.PI * 2); g.fill();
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
async function equipo(b, s, escritorio) {
  const ctx = await b.newContext(escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', s]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function leerCon(p, boton, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return (await p.textContent('#hecho')).replace(/\s+/g, ' ');
}
async function alDia(p, cond) {
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  return hasta(() => p.evaluate(cond), 8000);
}
const fichas = 'JSON.parse(localStorage.getItem("ca_accesos_fichas") || "{}")';
// La lista del turno de la caseta: cuántos renglones traen la foto de su lectura (la que se queda en el teléfono) y si sale 287
const verLista = p => p.evaluate(() => {
  const l = document.getElementById('lista');
  return { fotos: l.querySelectorAll('img[data-local]').length, con287: /00287/.test(l.textContent) };
});
const copiaOmitidos = `(JSON.parse(localStorage.getItem('ca_accesos_copia') || '{}').omitidos || []).length`;

(async () => {
  const b = await chromium.launch();
  try {
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES DEL BAJIO' });
    // La foto de 287 se tomó HOY (pruebas: no era él) y la de 412, ayer (real)
    let r = await subirFoto('ofp-0000000001', '00287', `${hoy} 00:00:30`);
    const foto287 = r.id;
    r = await subirFoto('ofp-0000000002', '00412', `${ayer} 10:00:00`);
    const foto412 = r.id;
    ok(foto287 > 0 && foto412 > 0, 'las fotos de 287 (hoy, de prueba) y 412 (ayer) están en el servidor');

    // ── 1) La caseta las tiene y las enseña ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => !!window.jsQR && !!window.CA_LECTOR_QR, null, { timeout: 10000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 2; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await alDia(p, `${fichas}.fotos && ${fichas}.fotos['287'] === ${foto287} && ${fichas}.fotos['412'] === ${foto412}`), 'la caseta sabe que 287 y 412 tienen foto');
    let h = await leerCon(p, '.cap.ent', '00287');
    ok(/ENTRADA REGISTRADA/.test(h) && !/Primera vez/.test(h) && await p.isVisible('#hecho .per-foto img'), 'antes de omitir: la ENTRADA de 287 enseña su foto (la de prueba)');
    ok(await hasta(async () => { const l = await verLista(p); return l.fotos === 1 && l.con287; }),
       'la lista del turno enseña esa ENTRADA con la foto de su lectura (la que se queda en el teléfono)');
    // «¿tiene entrada?» ya la tiene, como cualquier tableta que lleva rato abierta (cada minuto baja sólo lo nuevo)
    ok(await alDia(p, `(m => m.ultimo >= 1 && !!(m.m || {})['287'] && m.m['287'][0] === 'E')(JSON.parse(localStorage.getItem('ca_accesos_movs') || '{}'))`),
       '«¿tiene entrada?»: la caseta sabe que 287 entró');

    // ── 2) Administración omite hoy con su turno de noche ──
    const a = await equipo(b, ses('admin'), true);
    await a.goto(CDU + 'omitidos.html');
    await a.waitForSelector(`button[data-omitir="${hoy}"]`, { timeout: 10000 });
    ok(await a.isVisible('#txt-fotos'), 'la pantalla explica que las fotografías de personas de lo omitido dejan de enseñarse');
    ok(/1 fotografía/.test(await a.locator('#dias .dia', { has: a.locator(`button[data-omitir="${hoy}"]`) }).textContent()), 'el día de hoy dice su fotografía');
    await a.click(`button[data-omitir="${hoy}"]`);
    await hasta(async () => !/Revisando/.test(await a.textContent('#f-rev')));
    ok(/sólo hasta ahora/.test(await a.textContent('#f-hoy')) && /turno de noche de hoy/.test(await a.textContent('#f-hoy')),
       '«Todo el día» de hoy: avisa que es sólo hasta ahora y sugiere el turno de noche');
    ok(/hasta mañana a las 05:30/.test(await a.textContent('#txt-noche')), 'la opción dice: ' + (await a.textContent('#txt-noche')).trim());
    await a.check('input[name=rango][value=noche]');
    ok(await hasta(async () => /tampoco contará/.test(await a.textContent('#f-rev'))), 'con el turno de noche, la revisión se actualiza');
    let t = (await a.textContent('#f-rev')).replace(/\s+/g, ' ');
    ok(/1 entrada/.test(t) && /del .* 00:00 al .* a las 05:30/.test(t), 'dice cuánto y del inicio de hoy a las 05:30 de mañana: ' + t);
    ok(/1 fotografía de persona/.test(t) && /la caseta se la volverá a tomar/.test(t), '…y la foto que deja de enseñarse');
    ok(/También lo que se registre de ahora/.test(await a.textContent('#f-hoy')), 'el aviso: también lo que se registre de ahora a mañana a las 05:30');
    await a.screenshot({ path: 'tests/referencia/pantalla/omitidos_fotos_form.png', fullPage: true });
    await a.click('#b-omitir');
    ok(await hasta(async () => /fotografía de la persona que se tomó en ese periodo ya no se enseña/.test(await a.textContent('#toast'))), 'aviso: ' + await a.textContent('#toast'));
    await hasta(async () => /turno de noche/.test(await a.textContent('#omitidos')));
    t = (await a.textContent('#omitidos')).replace(/\s+/g, ' ');
    ok(/todo el día y su turno de noche/.test(t) && /Sigue omitiendo/.test(t) && /tampoco cuenta/.test(t) && /1 fotografía/.test(t), '«Omitidos ahora»: ' + t.slice(0, 200));
    await a.screenshot({ path: 'tests/referencia/pantalla/omitidos_fotos_hecho.png', fullPage: true });

    // ── 3) La caseta: la foto de 287 ya no está y se le vuelve a pedir; la de 412 sigue ──
    ok(await alDia(p, `${fichas}.fotos && !${fichas}.fotos['287'] && ${fichas}.fotos['412'] === ${foto412}`), 'la caseta se entera en su consulta de cada minuto (sin la de 287)');
    // Su lista del turno: lo de hoy ya no está, ni la foto de su lectura (la copia de la tableta lo deja fuera)
    ok(await alDia(p, `${copiaOmitidos} === 1`), 'la copia de la caseta trae el periodo omitido');
    ok(await hasta(async () => { const l = await verLista(p); return l.fotos === 0 && !l.con287; }),
       'la lista del turno ya no enseña la ENTRADA de hoy de 287 ni la foto de su lectura');
    ok(await hasta(() => p.evaluate(() => { const m = JSON.parse(localStorage.getItem('ca_accesos_movs') || '{}'); return m.sinc > 0 && !(m.m || {})['287']; })),
       '«¿tiene entrada?» se baja otra vez, sin la ENTRADA omitida');
    await p.fill('#buscar-q', '287'); await p.click('#buscar-form button[type=submit]');
    ok(await hasta(async () => /Sin entradas ni salidas/.test(await p.textContent('#per-resumen'))),
       '«Buscar persona»: 287 ya no tiene entradas ni salidas de hoy → ' + (await p.textContent('#per-resumen')).trim());
    await p.click('#per-cerrar');
    h = await leerCon(p, '.cap.sal', '00287');
    ok(/SALIDA REGISTRADA/.test(h) && /Primera vez: falta su fotografía/.test(h) && await p.isVisible('#hecho [data-foto-per]'), 'a 287 se le vuelve a pedir su foto («Primera vez»)');
    ok(/Sin entrada registrada/.test(h) && !/Entró a las/.test(h), '…y su ENTRADA de hoy ya no cuenta: «Sin entrada registrada»');
    await p.screenshot({ path: 'tests/referencia/pantalla/omitidos_fotos_caseta.png' });
    // Esa SALIDA es de esta noche (dentro del periodo omitido): llega al servidor, pero ni siquiera la caseta que la registró la enseña
    ok(await hasta(() => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00287' AND tipo = 'salida'") === '1', 10000), 'la SALIDA de esta noche llega al servidor');
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await espera(1500);
    let l = await verLista(p);
    ok(l.fotos === 0 && !l.con287, '…y la caseta que la registró tampoco la enseña en su lista (ni la foto de su lectura): no cuenta, como en las demás tabletas');
    h = await leerCon(p, '.cap.ent', '00412');
    ok(!/Primera vez/.test(h) && await p.isVisible('#hecho .per-foto img'), 'la de 412 (de ayer) sigue');

    // ── 4) Una foto que se toma esta noche (dentro del periodo omitido) no se queda ──
    h = await leerCon(p, '.cap.ent', '00287');
    await p.click('#hecho [data-foto-per]');
    await p.waitForSelector('#lqr.modo-foto:not([hidden])');
    await espera(400);
    await p.click('#lqr [data-a=foto-tomar]'); await p.waitForSelector('#lqr.congelada');
    await p.click('#lqr [data-a=foto-guardar]');
    await p.waitForSelector('#lqr', { state: 'hidden' });
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave = '287'") === '2', 10000), 'la foto nueva llega al servidor');
    ok(sql(`SELECT quitada_por FROM personal_fotos WHERE id = ${foto287}`) === 'DÍA OMITIDO: SE TOMÓ OTRA', '…y la de prueba queda en el historial');
    ok(await hasta(async () => /periodo omitido/.test(await p.textContent('#toast')), 6000), 'la caseta avisa: ' + await p.textContent('#toast'));
    h = await leerCon(p, '.cap.sal', '00287');
    ok(/Primera vez: falta su fotografía/.test(h), 'la próxima vez se le vuelve a pedir (lo de esta noche tampoco cuenta)');

    // ── 5) Volver a contar: la última foto de 287 se vuelve a enseñar ──
    await a.click('button[data-contar]');
    ok(await hasta(async () => /se vuelve a enseñar/.test(await a.textContent('#toast'))), 'Volver a contar: ' + await a.textContent('#toast'));
    const ultima = +sql("SELECT id FROM personal_fotos WHERE clave = '287' AND vigente = 1");
    ok(await alDia(p, `${fichas}.fotos && ${fichas}.fotos['287'] === ${ultima}`), 'la caseta recibe otra vez la foto de 287 (la última que se le tomó)');
    h = await leerCon(p, '.cap.ent', '00287');
    ok(!/Primera vez/.test(h) && await p.isVisible('#hecho .per-foto img'), 'y la enseña: ya no la pide');
    ok(await alDia(p, `${copiaOmitidos} === 0`), 'al volver a contar, la copia de la caseta ya no trae el periodo omitido');
    ok(await hasta(async () => { const x = await verLista(p); return x.fotos >= 2 && x.con287; }),
       '…y su lista vuelve a enseñar lo de hoy, con la foto de cada lectura');
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
