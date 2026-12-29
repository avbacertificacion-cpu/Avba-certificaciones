// EL CONTROL DOCUMENTAL, FASE 2, en pantalla (js/documental.js, proveedor.html, carnets.html, accesos.html; cuidado 51). Con las TRES
// plantas (plantas.sh). Empresas, personas y CURP inventadas.
//  1) El portal del proveedor (390 px): cada persona con su carnet «LAL-0001» y «⛔ Todavía no entra» con lo que le falta; arriba
//     «0/2 Personas que pueden entrar»; «🪪 Imprimir los carnets (2)» abre carnets.html sólo con los de su empresa (sin el PDF del servidor
//     ni el correo); un carnet de otra empresa no sale.
//  2) La caseta de LAL (el QR «LAL-0001»): la ENTRADA en ROJO «⛔ DOCUMENTOS: NO PUEDE ENTRAR» con lo que le falta, sin registrar y el
//     intento anotado una vez; «Buscar persona» / «VALIDAR PERSONA»: «⛔ NO PUEDE ENTRAR»; la tableta sola: el panel en rojo.
//  3) AVBA aprueba lo que falta: el MISMO carnet entra en verde («Documentos: N al día»); el portal dice «✔ Puede entrar a la planta».
//  4) Sin internet, la copia del equipo decide igual. 5) La revisión imprime los carnets de todas las empresas.
const { chromium } = require('playwright');
const { listaTipica } = require('./lista_tipica.js');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
const curp = c17 => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c17[i]) * (18 - i); return c17 + ((10 - (s % 10)) % 10); };
const C1 = curp('VIDR850312HNLLRM0'), C2 = curp('GOPM900101MDFNRR0'), C3 = curp('LOHJ781120HTSPRN0');

const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return r.json();
};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
let n = 0;
const uid = p => p + '-' + Date.now().toString(36) + '-' + (++n);
const hoja = async (tok, u) => {
  const fd = new FormData();
  fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', u); fd.append('n', '1');
  fd.append('archivo', new Blob([PDF], { type: 'application/pdf' }), 'doc.pdf');
  return (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
// Sube y aprueba (AVBA) lo que falta, con la fecha de hoy (así nada vence pronto)
const completar = async (tok, reqs, persona) => {
  for (const q of reqs) {
    if (q.cumple) continue;
    const u = uid('d');
    const datos = { uid: u, tipo_id: q.tipo_id, persona_id: persona, archivos: 1 };
    if (q.vigencia === 'V') datos.vence = masDias(hoy, 300);
    if (q.vigencia === 'D') datos.fecha = hoy;
    await pedir('DOC_SUBIR', tok, datos);
    await hoja(tok, u);
    const id = +sql(`SELECT id FROM doc_documentos WHERE uid = '${u}'`);
    const a = await pedir('DOC_REVISAR', 'tok-admin', { id, accion: 'aprobar', fecha: q.vigencia === 'D' ? hoy : '' });
    if (a.status !== 'success') ok(false, 'aprobar ' + q.nombre + ': ' + a.message);
  }
};

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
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
async function pagina(b, s, ancho = 390, conCamara = false) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, isMobile: ancho < 600, hasTouch: ancho < 600, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_lal_sesion', s]);
  if (conCamara) await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function entrar(b, usuario, pass, re) {
  const p = await pagina(b, null);
  await p.goto(LAL + 'login.html');
  await p.waitForSelector('#f-login:not([hidden])');
  for (let i = 0; i < 5; i++) {
    await p.fill('#usuario', usuario); await p.fill('#password', pass);
    await p.waitForTimeout(80);
    if ((await p.inputValue('#usuario')) === usuario && (await p.inputValue('#password')) === pass) break;
  }
  await Promise.all([p.waitForURL(re, { timeout: 15000 }), p.click('#b-login')]);
  return p;
}
async function leerCon(p, boton, codigo) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return { clase: await p.getAttribute('#hecho', 'class'), texto: await txt(p, '#hecho') };
}
async function buscar(p, q) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.fill('#buscar-q', q);
  await p.click('#buscar-form button[type=submit]');
  await p.waitForSelector('#v-persona:not([hidden]) #per-vered:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !/^Consultando/.test(document.getElementById('per-resumen').textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await espera(400);
  const r = { color: await p.getAttribute('#per-vered', 'data-vered'), texto: await txt(p, '#per-vered'), req: await txt(p, '#per-req') };
  await p.click('#per-cerrar'); await p.waitForSelector('#v-persona', { state: 'hidden' });
  return r;
}
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, nombre) => { if (CAP) await p.screenshot({ path: CAP + '/' + nombre + '.png', fullPage: true }); };

(async () => {
  const b = await chromium.launch();
  try {
    // ── Los datos: la lista típica, dos empresas y tres personas (por la API) ──
    let r;
    ok(await listaTipica(LAL) === 16, 'la lista típica');
    r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba S.A. de C.V.', usuario: 'montajes.prueba', password: 'proveedor-123' });
    r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios del Golfo', usuario: 'andamios.golfo', password: 'proveedor-456' });
    const P1 = (await pedir('LOGIN', '', { usuario: 'montajes.prueba', password: 'proveedor-123' })).token;
    const P2 = (await pedir('LOGIN', '', { usuario: 'andamios.golfo', password: 'proveedor-456' })).token;
    const R1 = (await pedir('DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador', actividades: ['Trabajos en altura'] })).persona;
    const R2 = (await pedir('DOC_PERSONA_GUARDAR', P1, { nombre: 'María Gómez Pérez', curp: C2, puesto: 'Ayudante' })).persona;
    const R3 = (await pedir('DOC_PERSONA_GUARDAR', P2, { nombre: 'Juan López Hernández', curp: C3, puesto: 'Andamiero' })).persona;
    ok(R1.carnet === 'LAL-0001' && R2.carnet === 'LAL-0002' && R3.carnet === 'LAL-0003', 'tres personas registradas: LAL-0001, LAL-0002 y LAL-0003 (otra empresa)');

    // ── 1) El portal del proveedor ──
    const p = await entrar(b, 'montajes.prueba', 'proveedor-123', /proveedor\.html/);
    await p.waitForSelector('#c-entran');
    ok(/0\/2/.test(await txt(p, '#c-entran')) && /pueden entrar/.test(await txt(p, '#c-entran')), 'arriba: «0/2 Personas que pueden entrar»');
    await p.click('[data-dtab=personal]');
    await p.waitForSelector('#dper-entran');
    ok(/0 de 2 personas pueden entrar hoy/.test(await txt(p, '#dper-entran')), 'en «Personal»: «0 de 2 personas pueden entrar hoy»');
    ok(/Imprimir los carnets \(2\)/.test(await txt(p, '#dper-carnets')), 'y «🪪 Imprimir los carnets (2)»');
    const cab = await p.$$eval('.dper .dcarnet', l => l.map(x => x.textContent.trim()));
    ok(cab.includes('LAL-0001') && cab.includes('LAL-0002'), 'cada persona con su carnet: ' + cab.join(', '));
    await p.click('.dper:has-text("RAMIRO") .dper-cab');
    await p.waitForSelector('.dper.abierta [data-acceso=no]');
    const acc = await txt(p, '.dper.abierta [data-acceso=no]');
    ok(/Todavía no entra/.test(acc) && /FALTA: IDENTIFICACIÓN OFICIAL \(INE\)/.test(acc) && /Carnet para imprimir/.test(acc), 'RAMIRO: «⛔ Todavía no entra» con lo que le falta y «🪪 Carnet para imprimir»: ' + acc.slice(0, 120));
    ok(await deLado(p) <= 0, 'su portal con la tarjeta abierta no se sale de lado a 390 px');
    await foto(p, 'doc2_portal_no');
    await Promise.all([p.waitForURL(/carnets\.html\?ids=/), p.click('#dper-carnets')]);
    await p.waitForSelector('#controles:not([hidden])', { timeout: 10000 });
    ok(await p.isHidden('.opcion:has(input[value=fechas])') && await p.isHidden('.opcion:has(input[value=empresa])'), 'en carnets.html el proveedor no ve «por fechas» ni «una empresa»');
    ok(/2 personas de tu empresa/.test(await txt(p, '#c-todos')), '«Todos: 2 personas de tu empresa»');
    await p.waitForSelector('.hoja', { timeout: 10000 });
    const nums = await p.$$eval('.c.fr', l => l.map(x => x.dataset.carnet));
    ok(nums.length === 2 && nums.some(t => /LAL-0001/.test(t)) && nums.some(t => /LAL-0002/.test(t)) && !nums.some(t => /LAL-0003/.test(t)), 'la hoja sale lista con sus 2 carnets (no el de otra empresa)');
    ok(await p.isHidden('#b-pdf') && await p.isHidden('#b-correo') && await p.isVisible('#b-imprimir'), 'con «🖨 Imprimir», sin el PDF del servidor ni el correo');
    ok(await deLado(p) <= 0, 'carnets.html no se sale de lado a 390 px');
    await foto(p, 'doc2_carnets');
    await p.goto(LAL + 'carnets.html?ids=LAL-0003');
    await p.waitForSelector('#avisos:not([hidden])', { timeout: 10000 });
    ok(/no est/i.test(await txt(p, '#avisos')) && !(await p.$('.hoja')), 'el carnet de otra empresa no sale («no está»)');
    await p.goto(LAL + 'proveedor.html');
    await p.waitForSelector('#c-entran');

    // ── 2) La caseta de LAL ──
    const g = await pagina(b, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'PUNTO1', turno: 'D', llave_envio: llave('punto1') }, 412, true);
    await g.goto(LAL + 'accesos.html');
    await g.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.personas['1'] && x.personas['1'][3] && x.personas['1'][3].dc; } catch (e) { return false; } }, null, { timeout: 15000 });
    ok(true, 'la copia de la base del equipo trae los documentos de cada persona');
    let h = await leerCon(g, '.cap.ent', 'LAL-0001');
    ok(/vetado/.test(h.clase) && /NO AUTORIZADO PARA ENTRAR/.test(h.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto), 'RAMIRO: la ENTRADA en ROJO «PERSONAL NO AUTORIZADO PARA ENTRAR»');
    ok(/DOCUMENTOS: NO PUEDE ENTRAR/.test(h.texto) && /FALTA: IDENTIFICACIÓN OFICIAL \(INE\)/.test(h.texto) && /SU EMPRESA: 8 DOCUMENTOS PENDIENTES/.test(h.texto) && !/ENTRADA REGISTRADA/.test(h.texto),
       '«⛔ DOCUMENTOS: NO PUEDE ENTRAR» con lo suyo (5) y lo de su empresa en un renglón («SU EMPRESA: 8 DOCUMENTOS PENDIENTES»), sin registrar');
    ok(await g.evaluate(() => { const c = document.querySelector('#hecho .veto-caja'); const r = c.getBoundingClientRect(); return c.querySelectorAll('.mot').length === 6 && r.bottom <= innerHeight; }),
       'los 6 renglones caben en la pantalla del teléfono (no se corta)');
    ok(!/RUTA CRÍTICA/.test(h.texto), 'no dice «RUTA CRÍTICA»: son sus documentos');
    await foto(g, 'doc2_caseta_rojo');
    h = await leerCon(g, '.cap.ent', 'LAL-0001');
    ok(/NO AUTORIZADO PARA ENTRAR/.test(h.texto), 'otra vez: sigue en rojo');
    await espera(2500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00001','1')") === '0', 'su entrada NO se registró en el servidor');
    ok(sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00001' AND tipo = 'RUTA_CRITICA'") === '1', 'el intento quedó UNA vez en las incidencias');
    ok(/^Documentos: /.test(sql("SELECT detalle FROM accesos_incidencias WHERE codigo = '00001'")), 'su detalle dice «Documentos: …»');
    let v = await buscar(g, '00002');
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /FALTA:/.test(v.texto) && /no se registró ninguna entrada/i.test(v.texto), '«Buscar persona» a MARÍA: «⛔ NO PUEDE ENTRAR» (sólo consulta)');
    // La tableta sola (lectura continua en la ENTRADA)
    await g.click('#btn-carril-ent');
    await g.waitForSelector('#lqr:not([hidden])');
    await g.evaluate(u => window.__qr(u), svgQR('LAL-0002'));
    await g.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /NO AUTORIZADO PARA ENTRAR/.test(x.textContent); }, null, { timeout: 8000 });
    const panel = await txt(g, '#lqr .lqr-panel');
    ok(/MARÍA GÓMEZ PÉREZ|MARIA GOMEZ PEREZ/.test(panel) && /DOCUMENTOS/.test(panel) && /FALTA:/.test(panel) && /SU EMPRESA: 8 DOCUMENTOS PENDIENTES/.test(panel) && /No se registró su entrada/.test(panel) && (await g.getAttribute('#lqr .lqr-panel', 'class')).includes('rojo'),
       'la tableta sola: MARÍA, el panel en rojo con sus documentos, sin registrar');
    await g.evaluate(() => window.__qr(null));
    await g.click('#lqr .lqr-cancelar').catch(() => {});
    await espera(1500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00002','2')") === '0', 'la de MARÍA tampoco se registró');
    await g.context().close();

    // ── 3) AVBA aprueba lo que falta (de la empresa y de RAMIRO): el MISMO carnet entra ──
    r = await pedir('DOC_MIO', P1, {}, 'GET');
    await completar(P1, r.req, 0);
    await completar(P1, r.personas.find(x => x.id === R1.id).req, R1.id);
    const g2 = await pagina(b, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'PUNTO1', turno: 'D', llave_envio: llave('punto1') }, 412, true);
    await g2.goto(LAL + 'accesos.html');
    await g2.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.personas['1'] && x.personas['1'][3].dc.every(d => d[1] === 'ok'); } catch (e) { return false; } }, null, { timeout: 15000 });
    h = await leerCon(g2, '.cap.ent', 'LAL-0001');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion|morado/.test(h.clase) && !/NO PUEDE ENTRAR/.test(h.texto), 'aprobado todo: el MISMO carnet, ENTRADA REGISTRADA en verde');
    ok(/Documentos: \d+ al día/.test(h.texto), '…con «Documentos: N al día»');
    await foto(g2, 'doc2_caseta_verde');
    await espera(2500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00001','1') AND tipo = 'entrada'") === '1', 'su entrada se registró');
    v = await buscar(g2, '00001');
    ok(v.color === 'verde' && /TIENE TODO/.test(v.texto), '«Buscar persona»: «✔ TIENE TODO · PUEDE ENTRAR»');
    // ── 4) Sin internet: la copia del equipo decide igual ──
    await g2.context().setOffline(true);
    h = await leerCon(g2, '.cap.ent', 'LAL-0002');
    ok(/NO AUTORIZADO PARA ENTRAR/.test(h.texto) && /DOCUMENTOS: NO PUEDE ENTRAR/.test(h.texto), 'sin internet: MARÍA sigue en rojo (la copia del equipo)');
    await g2.context().setOffline(false);
    await g2.context().close();

    // El portal: RAMIRO puede entrar
    await p.reload();
    await p.waitForSelector('#c-entran');
    ok(/1\/2/.test(await txt(p, '#c-entran')), 'el portal: «1/2 Personas que pueden entrar»');
    await p.click('[data-dtab=personal]');
    await p.click('.dper:has-text("RAMIRO") .dper-cab');
    await p.waitForSelector('.dper.abierta [data-acceso=si]');
    ok(/Puede entrar a la planta/.test(await txt(p, '.dper.abierta [data-acceso=si]')), 'RAMIRO: «✔ Puede entrar a la planta»');
    ok(/1 de 2 personas pueden entrar hoy/.test(await txt(p, '#dper-entran')), '«1 de 2 personas pueden entrar hoy»');
    await foto(p, 'doc2_portal_si');
    await p.context().close();

    // ── 5) La revisión imprime los carnets de todas las empresas ──
    await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'revisora.uno', nombre: 'Revisora Uno', rol: 'REVISOR', password: 'revisora-123' });
    const q = await entrar(b, 'revisora.uno', 'revisora-123', /documental\.html/);
    await q.goto(LAL + 'carnets.html');
    await q.waitForSelector('#controles:not([hidden])', { timeout: 10000 });
    await q.click('.opcion:has(input[value=todos])');
    await q.click('#b-preparar');
    await q.waitForSelector('.hoja', { timeout: 10000 });
    const todos = await q.$$eval('.c.fr', l => l.map(x => x.dataset.carnet));
    ok(todos.length === 3 && await q.isHidden('#b-pdf') && await q.isHidden('#b-correo'), 'la revisión imprime los 3 (todas las empresas), sin el PDF del servidor ni el correo');
    ok((await q.getAttribute('#atras', 'href')) === 'documental.html', 'y su flecha regresa a Control documental');
    await q.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  } finally {
    await b.close();
    console.log(fallas ? '\n' + fallas + ' falla(s)' : '\nTodo bien');
    process.exit(fallas ? 1 : 0);
  }
})();
