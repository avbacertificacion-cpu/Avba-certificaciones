// LA INVITACIÓN CON USUARIO Y CONTRASEÑA, Y EL QR DE CADA PERSONA, en pantalla (documental.html → «Invitaciones», proveedor.html,
// js/documental.js; cuidado 51). Pedidos del usuario (21/12/2026): «se debe enviar un usuario y una contraseña… generarse automáticamente»,
// «el cliente deberá poder descargar el QR de su personal una vez que haya llenado los datos básicos: nombre, puesto» y «los códigos QR son
// únicos e intransferibles». El administrador de la planta invita (en un teléfono); la empresa entra en su teléfono con lo que le llegó, cambia su
// contraseña, completa sus datos, registra a una persona con su nombre y su puesto y descarga su QR (se lee con jsQR); al escribir a otra
// persona en su lugar, la ventana lo pregunta y cada quien queda con el suyo. Con un servidor de correo de prueba y las TRES plantas
// (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const { listaTipica } = require('./lista_tipica.js');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Las preguntas del navegador (confirm) que salieron en una página, para revisarlas; se aceptan salvo p.decirNo */
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City', acceptDownloads: true });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  p.preguntas = []; p.decirNo = false;
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.preguntas.push(d.message()); return p.decirNo ? d.dismiss() : d.accept(); });
  return p;
}
async function entrar(b, usuario, pass, re, ancho) {
  const p = await pagina(b, null, ancho);
  await p.goto(LAL + 'login.html');
  await p.waitForSelector('#f-login:not([hidden])');
  await p.waitForTimeout(150);
  await p.fill('#usuario', usuario); await p.fill('#password', pass);
  await Promise.all([p.waitForURL(re, { timeout: 8000 }), p.click('#b-login')]);
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 6000 }).catch(async e => { throw new Error('el aviso no dice ' + re + ': «' + await texto(p, '#toast') + '»'); });
  return texto(p, '#toast');
}
const PUERTO_SMTP = 2529, CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
/** Qué dice el QR de una imagen (data: o de una descarga), leído con jsQR en la página */
const leerQr = async (p, src) => {
  await p.addScriptTag({ url: LAL + 'js/qr/jsQR.min.js' });
  return p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const q = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height); return { texto: q && q.data, w: c.width, h: c.height }; }, src);
};
(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs');
  const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
  execSync(`mysql -uroot -e "DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;"`);
  execSync(`mariadb -uprueba -pprueba -h127.0.0.1 ca_prueba_gestion -e "CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190), from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT); INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', 'certificaciones@avba.com.mx', 'x', 'certificaciones@avba.com.mx', 'AVBA', 'AVBA', '', '')"`);
  fs.mkdirSync('/tmp/ca-plantas/config', { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, "<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n");
  await listaTipica(LAL);
  const b = await chromium.launch();
  try {
    // ── 1) El administrador de la planta invita, desde su teléfono ──
    const a = await pagina(b, PLANTA);
    await a.goto(LAL + 'index.html');
    await a.waitForSelector('#m-documental:visible');                                               // (a la vista y el primero, cuidado 61)
    ok(/Contratistas/.test(await texto(a, '#m-documental')), 'su menú: «' + (await texto(a, '#m-documental')).slice(0, 60) + '»');
    await Promise.all([a.waitForURL(/documental\.html/), a.click('#m-documental')]);
    await a.waitForSelector('#t-emp[aria-selected=true]');
    ok((await a.$$eval('.tabs [data-tab]', l => l.filter(x => !x.hidden).map(x => x.getAttribute('data-tab')))).join() === 'emp,inv,tipos', 've Empresas, Invitaciones y los documentos que se piden');
    await a.click('#t-inv');
    await a.waitForFunction(() => !document.getElementById('i-ok').disabled);
    await a.click('#i-ok');
    ok(/nombre de la empresa/.test(await texto(a, '#i-err')), 'sin el nombre no se manda (de ahí sale su usuario)');
    await a.fill('#i-empresa', 'Montajes Industriales Demo S.A. de C.V.');
    await a.fill('#i-correo', 'contacto@montajes-demo.com');
    await a.fill('#i-nota', 'Los necesitamos antes del lunes.');
    await a.click('#i-ok');
    await a.waitForSelector('#acc-v:not([hidden])');
    const U = await texto(a, '#acc-usuario'), K = await texto(a, '#acc-clave');
    ok(U === 'montajes' && /^\w{4}-\w{4}-\w{4}$/.test(K) && /Se mandó su acceso/.test(await texto(a, '#acc-tit')), 'se mandó: usuario «' + U + '» y su contraseña a la vista para copiarla');
    const wa = decodeURIComponent(await a.getAttribute('#acc-wa', 'href'));
    ok(wa.startsWith('https://wa.me/?text=') && wa.includes(U) && wa.includes(K) && wa.includes('proveedor.html'), '«Mandar por WhatsApp» lleva la dirección, el usuario y la contraseña');
    await foto(a, 'inv-1-acceso');
    ok(await deLado(a) <= 0, 'la ventana no se sale de lado');
    await a.click('#acc-x');
    ok((await texto(a, '#acc-clave')) === '' && !(await a.getAttribute('#acc-wa', 'href')), 'al cerrarla no queda la contraseña en la página');
    await a.waitForSelector('.inv[data-estado=pendiente]');
    ok(/Montajes Industriales Demo/.test(await texto(a, '.inv')) && /Usuario montajes/.test(await texto(a, '.inv')) && /Todavía no entra/.test(await texto(a, '.inv')), 'la lista: su usuario y «Todavía no entra»');
    await foto(a, 'inv-2-lista');
    await new Promise(r => setTimeout(r, 200));
    const m = smtp.mensajes.find(x => x.para.includes('contacto@montajes-demo.com'));
    ok(m && m.html.includes(K) && /Entrar al portal/.test(m.html), 'el correo trae lo mismo');
    if (CAP) { const c = await pagina(b, null, 700); await c.setContent(m.html); await foto(c, 'inv-3-correo'); }
    // El nombre de una que ya está: pregunta antes
    await a.fill('#i-empresa', 'MONTAJES INDUSTRIALES DEMO SA DE CV'); await a.fill('#i-correo', 'otro@montajes-demo.com');
    a.decirNo = true; await a.click('#i-ok');
    await a.waitForFunction(() => !document.getElementById('i-ok').disabled);
    ok(/Ya está la empresa/.test(a.preguntas.join()) && await a.isHidden('#acc-v'), 'una que ya está: pregunta antes de mandarle otro acceso (y con «Cancelar» no pasa nada)');
    a.decirNo = false;

    // ── 2) La empresa entra con lo que le llegó ──
    const p = await entrar(b, U, K, /proveedor\.html/);
    await p.waitForSelector('#todo:not([hidden])');
    ok(await p.isVisible('#c-clave') && (await p.$$('#pasos li')).length === 3, 'su portal: «Cambia tu contraseña» y los 3 primeros pasos');
    await foto(p, 'inv-4-portal');
    ok(await deLado(p) <= 0, 'nada se sale de lado');
    await p.click('#b-clave');
    await p.fill('#p-actual', K); await p.fill('#p-nueva', 'MontajesDemo26'); await p.fill('#p-nueva2', 'MontajesDemo26');
    await p.click('#b-pass-ok'); await p.waitForSelector('text=se adivina fácil'); ok(await p.isVisible('#c-clave'), 'con el nombre de su empresa y un número no la deja, y dice por qué');
    await p.fill('#p-actual', K); await p.fill('#p-nueva', 'Andamio-Azul-26'); await p.fill('#p-nueva2', 'Andamio-Azul-26');
    await p.click('#b-pass-ok');
    await p.waitForSelector('#c-clave', { state: 'hidden' });
    ok(true, 'la cambia y el aviso se quita');
    await p.click('#b-datos');
    await p.fill('#d-rfc', 'abc'); await p.click('#d-ok');
    await p.waitForSelector('#d-err:not([hidden])');
    ok(/formato de un RFC/.test(await texto(p, '#d-err')), 'un RFC mal escrito se dice en la ventana');
    await p.fill('#d-rfc', 'mid010203ab1'); await p.fill('#d-contacto', 'Laura Demo');
    await foto(p, 'inv-5-datos');
    await p.click('#d-ok');
    await p.waitForSelector('#dat-v', { state: 'hidden' });
    await p.waitForFunction(() => /MID010203AB1/.test(document.getElementById('emp-nombre').textContent));
    ok(true, 'completa los datos de su empresa');

    // ── 3) Registra a una persona con su nombre y su puesto: y sale su QR, con el que entra ──
    await p.click('[data-paso=persona]');
    await p.waitForSelector('#dper-v:not([hidden])');
    ok(!(await p.evaluate(() => document.getElementById('dper-mas').open)) && await p.isHidden('#dper-nombre-tx'), 'pide sólo nombre y puesto; la CURP y lo demás, después');
    await p.fill('#dper-nombre', 'Pedro Ramírez Soto');
    await p.click('#dper-ok');
    ok(/puesto/.test(await texto(p, '#dper-err')), 'sin puesto no');
    await p.fill('#dper-puesto', 'Soldador');
    await foto(p, 'inv-6-persona');
    await p.click('#dper-ok');
    await p.waitForSelector('#dqr:not([hidden])');
    ok(await p.isHidden('#dqr-con') && await p.isHidden('#dqr-ver') && await p.isVisible('#dqr-baja'), 'al registrarlo sale su QR para descargarlo, sin hablar de la INE');
    await p.waitForFunction(() => document.getElementById('dqr-img').naturalWidth > 0);
    let q = await leerQr(p, await p.getAttribute('#dqr-img', 'src'));
    ok(q.texto === 'LAL-0001', 'el QR se lee: «' + q.texto + '» (' + q.w + '×' + q.h + ')');
    ok(/todavía no entra: faltan 12 documentos/.test(await texto(p, '#dqr-entra')), 'y dice que todavía no entra');
    await foto(p, 'inv-7-qr');
    ok(await deLado(p) <= 0, 'la ventana del QR cabe en el teléfono');
    const [des] = await Promise.all([p.waitForEvent('download'), p.click('#dqr-baja')]);
    const img = fs.readFileSync(await des.path());
    q = await leerQr(p, 'data:image/png;base64,' + img.toString('base64'));
    ok(des.suggestedFilename() === 'QR_LAL-0001_PEDRO_RAMIREZ_SOTO.png' && q.texto === 'LAL-0001', 'se descarga como «' + des.suggestedFilename() + '»');
    if (CAP) fs.writeFileSync(CAP + '/inv-7-qr-descargado.png', img);
    await p.click('#dqr-x');
    ok(/⬇/.test(await texto(p, '.dper.abierta')) && !/respaldo/.test(await texto(p, '.dper.abierta')) && /Todavía no entra/.test(await texto(p, '.dper.abierta')), 'el botón queda en su tarjeta');
    await foto(p, 'inv-8-tarjeta');

    // ── 4) Escribe a otra persona en su lugar ──
    await p.click('.dper.abierta [data-editar]');
    await p.fill('#dper-nombre', 'Juan Carlos Mendoza Ríos'); await p.fill('#dper-puesto', 'Pintor');
    await p.click('#dper-ok');
    await p.waitForSelector('#dper-otra:not([hidden])');
    ok(/no se le pasa a nadie más/.test(await texto(p, '#dper-otra-tx')) && (await p.$$('#dper-otra-b button')).length === 2, 'pregunta: «' + (await texto(p, '#dper-otra-tx')).slice(0, 110) + '…»');
    await foto(p, 'inv-9-otra-persona');
    ok(await deLado(p) <= 0 && await p.$$eval('#dper-otra-b button', l => l.every(x => { const r = x.getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; })), 'la pregunta va sola y sus botones se ven completos');
    await p.click('[data-otra=no]');
    ok(await p.isHidden('#dper-otra') && await p.isVisible('#dper-ok'), '«Regresar» deja corregir el nombre');
    await p.click('#dper-ok');
    await p.waitForSelector('#dper-otra:not([hidden])');
    await p.click('[data-otra=otra_persona]');
    await p.waitForSelector('#dqr:not([hidden])');
    await p.waitForFunction(() => /JUAN CARLOS/.test(document.getElementById('dqr-tit').textContent));
    const yaNo = /El QR LAL-0001 de PEDRO RAMIREZ SOTO ya no sirve/.test(await texto(p, '#dqr-ok'));
    await p.waitForFunction(() => /JUAN CARLOS/.test(document.getElementById('dqr-img').alt));
    q = await leerQr(p, await p.getAttribute('#dqr-img', 'src'));
    ok(q.texto === 'LAL-0002' && yaNo, 'Juan recibe el suyo (' + q.texto + ') y dice que el de Pedro ya no sirve');
    await p.click('#dqr-x');
    await p.click('.dbajas summary');
    if (!(await p.$('.dbajas .dper.abierta'))) await p.click('.dbajas .dper-cab');      // sólo queda abierta la última persona
    await p.waitForSelector('.dbajas .dper.abierta');
    ok(/Su QR LAL-0001 ya no sirve y no se le da a nadie más/.test(await texto(p, '.dbajas')) && !(await p.$('.dbajas [data-qr]')), 'Pedro queda en «Dadas de baja» con su QR apagado');
    await foto(p, 'inv-10-bajas');
    ok(await deLado(p) <= 0, 'nada se sale de lado');

    // ── 5) La planta ve que ya entró ──
    await a.click('#t-emp'); await a.click('#t-inv');
    await a.waitForSelector('.inv[data-estado=aceptada]');
    ok(/Ya entró/.test(await texto(a, '.inv')) && /0 de 1 persona puede entrar/.test(await texto(a, '.inv')), 'la planta ve que ya entró y cómo va');
    await a.click('.inv [data-inv-emp]');
    await a.waitForSelector('#ficha:not([hidden]) #f-doc .dreq');
    ok(/Mandarle otra contraseña/.test(await texto(a, '#b-emp-correo')), 'en su ficha: «Mandarle otra contraseña»');
    await foto(a, 'inv-11-ficha');
    ok(await deLado(a) <= 0, 'la ficha cabe en el teléfono');
  } catch (e) { for (const [i, c] of b.contexts().entries()) for (const x of c.pages()) await x.screenshot({ path: `/tmp/ca-falla-${process.pid}-${i}.png` }).catch(() => {}); console.log('capturas: /tmp/ca-falla-' + process.pid + '-*.png'); throw e;
  } finally { await b.close(); await smtp.cerrar(); }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.stack); process.exit(1); });
