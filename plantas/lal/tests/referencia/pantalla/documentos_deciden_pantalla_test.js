// LA LAGUNA: LOS DOCUMENTOS DECIDEN QUIÉN ENTRA, de punta a punta (cuidado 61). Pedido del usuario (28/12/2026): «Necesito que prepares la planta de
// Gómez Palacio Durango… Porque ahí vamos a hacer las pruebas de lectura, de documentación. Vamos a mandar los links a los clientes, a los
// proveedores, para que suban su información, la analicemos y conectemos el servicio de entradas y salidas». Una empresa hace el camino completo:
//  1) La planta vacía: el menú de Administración empieza por los documentos y su aviso lleva a invitar. 2) La invitación: el correo dice «La Laguna»,
//  no las siglas. 3) La empresa entra con el enlace del correo, registra a su gente y le sale su QR. 4) En la caseta ese QR sale en ROJO: le faltan
//  documentos. 5) Los sube, Gemini (de prueba) los lee y AVBA los aprueba. 6) El MISMO QR entra en verde y, al volver a pasar, sale en azul.
//  7) Uno rechazado la deja otra vez fuera. 8) Quien no sube documentos (AVBA) entra por «Personal por empresa»; nadie está en las dos listas.
// Con las reglas de verdad de la planta (plantas.sh); la cámara, el correo y Gemini se simulan. Empresas, personas y correos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload }) })).json();
const texto = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const regs = c => sql(`SELECT GROUP_CONCAT(tipo ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${c}'`).replace('NULL', '');
const foto = async (p, n, todo = true) => { if (CAP) await p.screenshot({ path: `${CAP}/lal_${n}.png`, fullPage: todo }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const mosaicos = p => p.$$eval('#m-tablero', l => [...l[0].parentNode.children].filter(e => e.offsetParent).map(e => (e.querySelector('b') || {}).textContent));
/** Lo que lee una persona en un correo: sin etiquetas ni direcciones */
const loQueSeLee = h => h.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/https?:\S+/g, ' ').replace(/[\w.-]+\/controlaccesos-lal\S*/g, ' ');

const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  ctx.setDefaultTimeout(9000);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
/* La cámara de la tableta: un lienzo con el QR que «enseña» la persona (window.__qr) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d'); window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    const i = window.__cam.img; if (i) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(i, 220, 790, 280, 280); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/** La tableta de la caseta en ENTRADA Y SALIDA, con la cuenta del guardia */
async function caseta(b) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); localStorage.setItem('ca_lal_accesos_modo_equipo', JSON.stringify('A')); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 2500;
  }, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA', turno: '', modo: '', llave_envio: llave('punto1'), expira: '2099-01-01 00:00:00' });
  await ctx.addInitScript(camara);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(LAL + 'accesos.html');
  await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
  return p;
}
const panel = p => p.evaluate(() => {
  const x = document.querySelector('#lqr .lqr-panel'); if (!x || x.hidden) return null;
  const r = x.getBoundingClientRect();
  return { clase: x.className.replace('lqr-panel', '').trim(), texto: x.textContent.replace(/\s+/g, ' ').trim(), titulo: x.querySelector('.lqr-p-tit').textContent, botones: x.querySelectorAll('button').length,
           toda: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight };
});
async function pasar(p, qr, re = 'REGISTRADA|NO AUTORIZADO') {
  await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
  await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: 9000 }); }
  finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}

const PUERTO_SMTP = 2571, PUERTO_G = 8796 + 5, CONFIG_GESTION = '/tmp/ca-plantas/config/config.php', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
const HOJA_T = '/tmp/ca-doc-lal-' + process.pid + '.pdf'; process.on('exit', () => { try { fs.unlinkSync(HOJA_T); } catch (e) {} });      // una por corrida
fs.writeFileSync(HOJA_T, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs'), { geminiFalso, bien } = await import('./gemini_falso.mjs');
  // El correo del Sistema de Gestión y Gemini, de prueba
  const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
  execSync(`mysql -uroot -e "DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;"`);
  execSync(`mariadb -uprueba -pprueba -h127.0.0.1 ca_prueba_gestion -e "CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190), from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT); INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', 'certificaciones@avba.com.mx', 'clave-de-prueba', 'certificaciones@avba.com.mx', 'AVBA Certificaciones', '', '', '');"`);
  fs.mkdirSync('/tmp/ca-plantas/config', { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, "<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n");
  const orig = fs.readFileSync(CONFIG, 'utf8');
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G });
  const b = await chromium.launch();
  try {
    // ══ 1) La planta vacía: por dónde se empieza ══
    const a = await pagina(b, ADMIN);
    await a.goto(LAL + 'index.html');
    await a.waitForSelector('#aviso-base:visible');
    let m = await mosaicos(a);
    ok(m.slice(0, 4).join('|') === 'Control documental|Control de accesos|Tablero|Lectura automática', 'el menú de Administración: primero los documentos: ' + m.slice(0, 6).join(' · '));
    ok(/Todavía no hay nadie registrado/.test(await texto(a, '#aviso-base')) && /Falta pegar su clave/.test(await texto(a, '#m-gemini-tx')), 'dice por dónde empezar (invitar) y que falta la clave de la lectura automática');
    await foto(a, '1_menu'); ok(await deLado(a) <= 0, 'en el teléfono nada se sale de lado');
    const pl = await pagina(b, PLANTA); await pl.goto(LAL + 'index.html'); await pl.waitForSelector('#m-documental:visible'); await espera(400);
    m = await mosaicos(pl);
    ok(m.join('|') === 'Contratistas y sus documentos|Entradas y salidas|Personal por empresa|Tablero|Mi contraseña' && /sin subir documentos/.test(await texto(pl, '#m-base-empresas')), 'el del administrador de la planta: ' + m.join(' · '));
    await foto(pl, '1_menu_planta'); await pl.context().close();
    await Promise.all([a.waitForURL(/documental\.html/), a.click('#aviso-base')]);
    await a.waitForSelector('#p-inv:not([hidden])');
    ok(await a.getAttribute('#t-inv', 'aria-selected') === 'true', 'el aviso abre directo «Invitaciones»');
    await a.waitForFunction(() => /ármala en «Documentos que se piden»/.test(document.getElementById('inv-aviso').textContent));
    ok(await a.isDisabled('#i-ok'), 'sin la lista de documentos todavía no se invita: primero se dice qué se pide');
    // La lista (aquí, corta): uno de la empresa y dos de cada persona
    for (const t of [{ ambito: 'E', nombre: 'Opinión de cumplimiento del SAT', vigencia: 'D', dias: 30 }, { ambito: 'P', nombre: 'Identificación oficial', vigencia: 'N' }, { ambito: 'P', nombre: 'Alta del IMSS', vigencia: 'N' }]) {
      const r = await api('DOC_TIPO_GUARDAR', 'tok-admin', Object.assign({ paginas: 1, aviso_dias: 5 }, t)); if (r.status !== 'success') ok(false, 'la lista: ' + r.message);
    }
    ok((await api('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave })).status === 'success', 'se conecta Gemini (de prueba)');

    // ══ 2) La invitación ══
    await a.reload(); await a.waitForFunction(() => !document.getElementById('i-ok').disabled);
    await a.fill('#i-empresa', 'Montajes Laguna Demo S.A. de C.V.'); await a.fill('#i-correo', 'contacto@montajes-laguna-demo.com'); await a.click('#i-ok');
    await a.waitForSelector('#acc-v:not([hidden])');
    const U = await texto(a, '#acc-usuario'), K = await texto(a, '#acc-clave'), wa = decodeURIComponent(await a.getAttribute('#acc-wa', 'href'));
    ok(U === 'montajes' && wa.includes('La Laguna (Gómez Palacio, Durango)') && wa.includes(U) && wa.includes(K), 'se crea su cuenta «' + U + '»; el texto para WhatsApp dice qué planta es');
    await foto(a, '2_invitacion'); await a.click('#acc-x');
    ok(await hasta(() => smtp.mensajes.length === 1), 'sale un correo');
    const c = smtp.mensajes[0], enlace = ((c.html.match(/href="([^"]*controlaccesos-lal[^"]*)"/) || [])[1] || '').replace(/&amp;/g, '&');
    ok(c.para.join() === 'contacto@montajes-laguna-demo.com' && /La Laguna/.test(c.asunto) && c.html.includes('La Laguna (Gómez Palacio, Durango)') && c.html.includes(U) && c.html.includes(K), 'el correo: «' + c.asunto + '», con su usuario y su contraseña');
    ok(!/\bLAL\b/.test(c.asunto + ' ' + loQueSeLee(c.html)), 'y nunca las siglas: a un proveedor «LAL» no le dice nada');
    if (CAP) { const v = await pagina(b, null, 700); await v.setContent(c.html); await foto(v, '2_correo'); await v.context().close(); }

    // ══ 3) La empresa entra con el enlace de su correo ══
    const p = await pagina(b, null);
    ok(/proveedor\.html/.test(enlace), 'el enlace del correo: ' + enlace.replace(/^https?:\/\/[^/]+/, ''));
    await p.goto(LAL + enlace.split('/controlaccesos-lal/')[1]);
    await p.waitForSelector('#f-login:not([hidden])');
    await p.waitForFunction(() => /La Laguna/.test(document.getElementById('cab-tx').textContent));
    ok(/Portal de proveedores/.test(await texto(p, 'h1')) && /Planta La Laguna \(Gómez Palacio, Durango\)/.test(await texto(p, '#cab-tx')) && /te llegaron por correo/.test(await texto(p, '#login-tx')) && /te la mande otra vez/.test(await texto(p, '#pie')), 'el inicio de sesión le dice dónde está: «' + await texto(p, 'h1') + ' · ' + await texto(p, '#cab-tx') + '»');
    await foto(p, '3_login');
    await p.fill('#usuario', U); await p.fill('#password', K); await p.waitForTimeout(100);
    await Promise.all([p.waitForURL(/proveedor\.html/), p.click('#b-login')]);
    await p.waitForSelector('#todo:not([hidden])'); await p.waitForFunction(() => /La Laguna/.test(document.querySelector('header').textContent));
    ok(!/\bLAL\b/.test(await texto(p, 'header')), 'su portal: «' + await texto(p, 'header') + '»'); await foto(p, '3_portal');
    await p.click('[data-paso=persona]'); await p.waitForSelector('#dper-v:not([hidden])');
    await p.fill('#dper-nombre', 'Ramiro Esteban Villarreal Duarte'); await p.fill('#dper-puesto', 'Soldador'); await p.click('#dper-ok');
    await p.waitForSelector('#dqr:not([hidden])'); await p.waitForFunction(() => document.getElementById('dqr-img').naturalWidth > 0);
    ok(/todavía no entra: faltan 3 documentos/.test(await texto(p, '#dqr-entra')), 'registra a su gente y le sale su QR; todavía no entra: faltan 3 documentos');
    ok(/no se presta/.test(await texto(p, '#dqr-nota')) && !/fotograf/i.test(await texto(p, '#dqr')), 'y no promete una fotografía: aquí la caseta no las toma'); await foto(p, '3_qr', false);
    await p.click('#dqr-x');
    const PER = +sql('SELECT id FROM doc_personas LIMIT 1');
    ok(sql('SELECT codigo FROM personal') === '00001' && sql('SELECT empresa FROM personal').startsWith('MONTAJES LAGUNA DEMO'), 'entró sola a la base de la caseta: LAL-0001');

    // ══ 4) En la caseta: rojo, con lo que falta ══
    const t = await caseta(b);
    let x = await pasar(t, 'LAL-0001');
    ok(x.clase === 'rojo' && x.toda && /PERSONAL NO AUTORIZADO PARA ENTRAR/.test(x.titulo) && /RAMIRO ESTEBAN/.test(x.texto), 'sin documentos: toda la pantalla en ROJO: ' + x.texto.slice(0, 190)); await foto(t, '4_rojo', false);
    ok(/IDENTIFICACIÓN OFICIAL/i.test(x.texto) && /EMPRESA/i.test(x.texto) && !x.botones && regs('00001') === '', 'dice qué le falta, a ella y a su empresa; no se registra su entrada');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo='00001'") === '1'), 'y el intento queda anotado');

    // ══ 5) Sube sus documentos, Gemini los lee y AVBA los aprueba ══
    const subir = async (donde, resp) => {
      g.respuesta = resp;
      await p.locator(donde).locator('[data-subir]').first().click(); await p.waitForSelector('#dsub:not([hidden])');
      if (await p.isVisible('#dsub-fecha')) await p.fill('#dsub-fecha', dia(hoy, -3));
      fs.appendFileSync(HOJA_T, '% otro\n'); await p.setInputFiles('#dsub-a', HOJA_T); await p.waitForSelector('#dsub-hojas .pdf'); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' });
      await p.waitForSelector(donde + ' [data-ia=bien], ' + donde + ' [data-ia=mal], ' + donde + ' [data-ia=duda]', { timeout: 15000 });
    };
    if (!await p.$('.dper.abierta')) { await p.click('[data-dtab=personal]'); await p.click('.dper .dper-cab'); }
    await subir('.dper.abierta .dreq:has-text("Identificación oficial")', bien({ que_es: 'Credencial para votar', titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE' }));
    ok(/todo cuadra/i.test(await texto(p, '.dper.abierta .dreq:has-text("Identificación oficial")')), 'la identificación: Gemini la lee y todo cuadra; falta que la apruebe AVBA');
    await subir('.dper.abierta .dreq:has-text("Alta del IMSS")', bien({ que_es: 'Alta del IMSS', titular: 'LUCIA FERNANDA OCHOA MIRELES' }));
    ok(await p.$('.dper.abierta .dreq:has-text("Alta del IMSS") [data-ia=bien]') === null, 'el alta de OTRA persona: Gemini lo dice al momento: «' + (await texto(p, '.dper.abierta .dreq:has-text("Alta del IMSS") [data-ia]')).slice(0, 120) + '»'); await foto(p, '5_portal');
    await p.click('[data-dtab=docs]').catch(() => {});
    await subir('[data-dpanel=docs] .dreq:has-text("Opinión de cumplimiento del SAT")', bien({ que_es: 'Opinión de cumplimiento', titular: 'MONTAJES LAGUNA DEMO SA DE CV', fecha_documento: dia(hoy, -3), resultado: 'favorable', resultado_texto: 'Positiva' }));
    x = await pasar(t, 'LAL-0001'); ok(x.clase === 'rojo' && regs('00001') === '', 'subidos pero sin aprobar: sigue en ROJO (Gemini ayuda, AVBA decide)');
    // La revisión de AVBA, en su computadora
    const r1 = await pagina(b, ADMIN, 1280); await r1.goto(LAL + 'documental.html'); await r1.waitForFunction(() => document.querySelectorAll('#cola .item').length === 3); await foto(r1, '5_cola');
    ok(await r1.$$eval('#cola [data-ia=bien]', l => l.length) === 2, 'AVBA ve los 3 en su fila y cuáles cuadran');
    for (let i = 0; i < 2; i++) {
      await r1.locator('#cola .item:has([data-ia=bien])').first().click(); await r1.waitForSelector('#rev:not([hidden])'); if (!i) await foto(r1, '5_revisar', false);
      const antes = +sql("SELECT COUNT(*) FROM doc_documentos WHERE estado='A'"); await r1.click('#rv-aprobar'); await hasta(() => +sql("SELECT COUNT(*) FROM doc_documentos WHERE estado='A'") === antes + 1);
      if (await r1.isVisible('#rev')) await r1.click('#rev-x'); await espera(300);
    }
    ok(sql("SELECT COUNT(*) FROM doc_documentos WHERE estado='A'") === '2', 'aprueba los que cuadran');
    const malo = +sql("SELECT id FROM doc_documentos WHERE estado<>'A' ORDER BY id DESC LIMIT 1");
    let r = await api('DOC_REVISAR', 'tok-admin', { id: malo, accion: 'rechazar', motivo: 'Es el alta de otra persona' });
    ok(r.status === 'success' && await hasta(() => smtp.mensajes.length === 2), 'el que no es suyo lo rechaza y a la empresa le llega el aviso');
    const av = smtp.mensajes[1]; ok(/La Laguna/.test(av.asunto) && /Es el alta de otra persona/.test(av.html) && !/\bLAL\b/.test(av.asunto + ' ' + loQueSeLee(av.html)), 'el aviso: «' + av.asunto + '»');
    x = await pasar(t, 'LAL-0001'); ok(x.clase === 'rojo' && /ALTA DEL IMSS/i.test(x.texto) && !/IDENTIFICACIÓN OFICIAL/i.test(x.texto), 'con uno rechazado sigue en ROJO: ahora sólo dice ése: ' + x.texto.slice(0, 160));
    await p.reload(); await p.waitForSelector('[data-dtab=personal]'); await p.click('[data-dtab=personal]'); await p.click('.dper .dper-cab');
    await subir('.dper.abierta .dreq:has-text("Alta del IMSS")', bien({ que_es: 'Alta del IMSS', titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE' }));
    const bueno = +sql('SELECT MAX(id) FROM doc_documentos'); r = await api('DOC_REVISAR', 'tok-admin', { id: bueno, accion: 'aprobar' }); ok(r.status === 'success', 'la empresa sube el correcto y AVBA lo aprueba');

    // ══ 6) El MISMO QR: entra en verde y sale en azul ══
    x = await pasar(t, 'LAL-0001'); const t0 = Date.now();
    ok(x.clase === 'verde' && x.toda && /ENTRADA REGISTRADA/.test(x.titulo) && !x.botones && await hasta(() => regs('00001') === 'entrada'), 'con todo aprobado, el mismo QR entra en VERDE, sola: ' + x.texto.slice(0, 120)); await foto(t, '6_verde', false);
    await p.reload(); await p.waitForSelector('[data-dtab=personal]'); await p.click('[data-dtab=personal]'); await p.click('.dper .dper-cab');
    ok(/Puede entrar a la planta/.test(await texto(p, '.dper.abierta')), 'y en su portal la empresa lo ve: «✔ Puede entrar a la planta»'); await foto(p, '6_portal');
    r = await (await fetch(LAL + 'api/index.php?action=TABLERO&token=tok-planta', { headers: { Authorization: 'Bearer tok-planta' } })).json(); ok(r.status === 'success', 'el tablero de la planta responde');
    await espera(Math.max(0, 10500 - (Date.now() - t0)));
    x = await pasar(t, 'LAL-0001'); ok(x.clase === 'azul' && /SALIDA REGISTRADA/.test(x.titulo) && await hasta(() => regs('00001') === 'entrada,salida'), 'vuelve a pasar su QR: SALIDA, en azul'); await foto(t, '6_azul', false);

    // ══ 7) Si deja de cumplir, otra vez fuera ══
    await api('DOC_PERSONA_BAJA', 'tok-admin', { id: PER, activo: 0 }); await espera(10500);
    x = await pasar(t, 'LAL-0001'); ok(x.clase === 'rojo' && regs('00001') === 'entrada,salida', 'dada de baja por la empresa o AVBA: su QR ya no sirve: ' + x.texto.slice(0, 120));
    await api('DOC_PERSONA_BAJA', 'tok-admin', { id: PER, activo: 1 });

    // ══ 8) Quien no sube documentos ══
    const E = (await api('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'AVBA', correos: 'avba@prueba-demo.com' })).clave || sql('SELECT clave FROM base_empresas LIMIT 1');
    r = await api('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: E, nombre: 'Ramiro Esteban Villarreal Duarte', area: 'Obra', apto: 'SI' });
    ok(r.codigo === 'YA_ESTA' && /documento/i.test(r.message), 'a quien ya está en el control documental no se le da otro QR que no pida documentos: «' + r.message + '»');
    r = await api('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: E, nombre: 'NORMA ISELA TREVIÑO GARZA', area: 'Control de acceso', apto: 'SI' });
    const N = sql("SELECT codigo FROM personal WHERE nombre LIKE 'NORMA%'");
    ok(r.status === 'success' && /^2\d{4}$/.test(N), 'el personal de AVBA va en «Personal por empresa»: su QR es el ' + N);
    x = await pasar(t, N); ok(x.clase === 'verde' && await hasta(() => regs(N) === 'entrada'), 'y entra en VERDE sin subir documentos');
    x = await pasar(t, '29999'); ok(x.clase === 'rojo', 'un QR que no es de nadie: ROJO');
    ok(!t.errores.length, 'la caseta, sin errores: ' + t.errores.join(' · ')); await t.context().close();
    await a.goto(LAL + 'base-empresas.html'); await a.waitForSelector('#sin-docs:visible'); ok(/sin subir documentos/.test(await texto(a, '#sin-docs')), '«Personal por empresa» dice para quién es'); await foto(a, '8_personal');
    await a.goto(LAL + 'index.html'); await a.waitForSelector('#m-documental:visible'); await espera(700); ok(await a.isHidden('#aviso-base'), 'con gente registrada, el aviso del menú ya no sale');
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close(); fs.writeFileSync(CONFIG, orig); try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
  await smtp.cerrar(); await g.cerrar();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN'); process.exit(fallas ? 1 : 0);
})();
