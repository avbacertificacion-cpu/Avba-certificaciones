// EL ENVÍO POR CORREO en las pantallas de ATC (api/Correo.php, js/correo.js; cuidado 43). Pedido del usuario: «Vamos a implementar el
// envío de carnets por correo electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó… Lo mismo para el
// perfil de guardia. Ellos también deben poder enviar el reporte de incidencias al terminar su turno… Ellos puedan seleccionar las
// incidencias que desean reportar y enviarla a un correo que nos proporcionen».
//  · Cuentas (Administración AVBA): «✉ Correos del cliente · Planta ATC»: de qué correo salen, agregar uno, mandar una prueba, los
//    últimos envíos y quitar un correo.
//  · La caseta (el guardia): «✉ Enviar por correo» en las incidencias del turno: elegir cuáles y a quién; las ya mandadas, marcadas.
//  · La caseta del administrador de la planta: lo mismo y, además, puede escribir otro correo.
//  · En un teléfono de 390 px nada se sale de lado.
// (Aquí no hay carnets de ingreso: cada quien entra con la credencial del cliente.)
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh), un servidor de correo de PRUEBA (smtp_falso.mjs) y el correo del
// «Sistema de Gestión» armado aquí (su config.php en la raíz del sitio y su tabla avba_smtp_config). Hora fija: hoy a las 12:00, en la
// pantalla y en el servidor. Personas y correos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const ATC = 'http://localhost:8796/controlaccesos/';
const PUERTO_SMTP = 2527, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 12:00:00`;
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (accion, tok, payload = {}) => (await fetch(ATC + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const esperar = ms => new Promise(r => setTimeout(r, ms));
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const GUARDIA = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' };

async function pagina(b, s, ancho) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 860 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': AHORA });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${hoy}T12:00:00-06:00`));
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const toast = (p, re) => p.waitForFunction(r => new RegExp(r).test(document.getElementById('toast').textContent), re.source, { timeout: 15000 });

(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs');
  const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
  const b = await chromium.launch();
  try {
    // ── El correo del Sistema de Gestión (como en el hosting: su config.php en la raíz y su tabla avba_smtp_config) ──
    root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
          GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
    sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
           from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190));
         INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-pantalla', '${DE}', 'AVBA', '')`, 'ca_prueba_gestion');
    fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
    fs.writeFileSync(CONFIG_GESTION, "<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n");
    // La gente y dos incidencias del turno del guardia
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'CONSTRUCTORA DEMO' });
    await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: 'cp-inc-1', incidencia: 'TELEFONO', detalle: 'Celular sin permiso, se guardó en el locker', capturado: hoy + ' 11:35:00', lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
    await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: 'cp-inc-2', incidencia: 'CONDUCTA', detalle: 'Discutió en la fila', capturado: hoy + ' 11:45:00', lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });

    // ── Cuentas: «✉ Correos del cliente» ──
    let p = await pagina(b, ADMIN, 390);
    await p.goto(ATC + 'cuentas.html');
    await p.waitForSelector('#co-estado [data-co-ok]');
    ok(/Los correos salen de certificaciones@avba\.com\.mx/.test(await texto(p, '#co-estado')) && /Sistema de Gestión/.test(await texto(p, '#co-estado')),
       'Cuentas: «Los correos salen de certificaciones@avba.com.mx (el correo del Sistema de Gestión…)»');
    await p.waitForSelector('#co-lista [data-co-vacio]');
    await p.waitForFunction(() => document.getElementById('co-planta').textContent.trim() !== '');      // lo escribe al llegar las cuentas
    ok(/sólo de la planta ATC/.test(await texto(p, '#co-planta')) && /Planta ATC/.test(await texto(p, '#c-correos h2')),
       'ATC: «✉ Correos del cliente · Planta ATC» en Cuentas, con su propia lista (vacía)');
    await p.fill('#co-correo', 'seguridad@cliente-demo.com'); await p.fill('#co-nombre', 'Seguridad del cliente');
    await p.click('#b-co-agregar');
    await p.waitForSelector('#co-lista [data-co]');
    ok(/Seguridad del cliente/.test(await texto(p, '#co-lista')) && /seguridad@cliente-demo\.com/.test(await texto(p, '#co-lista')) && /Agregado el .* por ADMINISTRACION/.test(await texto(p, '#co-lista')),
       'agrega el correo del cliente (con su nombre, cuándo y quién)');
    smtp.vaciar();
    await p.click('[data-co-probar]');
    await toast(p, /Se mandó el correo de prueba/);
    await esperar(100);
    ok(smtp.mensajes.length === 1 && smtp.mensajes[0].para.join() === 'seguridad@cliente-demo.com' && smtp.mensajes[0].de === DE, '«Mandar prueba»: llega el correo de prueba');
    await p.click('#co-envios summary');
    await p.waitForSelector('#co-envios-l [data-envio=enviado]');
    ok(/Correo de prueba/.test(await texto(p, '#co-envios-l')) && /✔ Enviado/.test(await texto(p, '#co-envios-l')), '«Últimos envíos»: el correo de prueba, enviado');
    ok(await sinLado(p), 'Cuentas en un teléfono (390 px): nada se sale de lado');
    await (await p.$('#c-correos')).screenshot({ path: path.join(__dirname, 'correo_cuentas.png') });
    await p.fill('#co-correo', 'equivocado@cliente-demo.com');
    await p.click('#b-co-agregar');
    await p.waitForFunction(() => document.querySelectorAll('#co-lista [data-co]').length === 2);
    await p.click('[data-co-correo="equivocado@cliente-demo.com"]');
    await p.waitForFunction(() => document.querySelectorAll('#co-lista [data-co]').length === 1);
    ok(/seguridad@cliente-demo\.com/.test(await texto(p, '#co-lista')) && !/equivocado/.test(await texto(p, '#co-lista')), '«Quitar» saca de la lista un correo que se agregó por error');
    await p.context().close();

    // ── La caseta: el guardia manda las incidencias del turno ──
    p = await pagina(b, GUARDIA, 390);
    await p.goto(ATC + 'accesos.html');
    await p.waitForSelector('#inc-correo-fila:not([hidden])', { timeout: 20000 });
    await p.click('#b-inc-correo');
    await p.waitForSelector('#ic-lista input[data-ic]');
    const marcadas = await p.$$eval('#ic-lista input[data-ic]', l => l.map(i => i.checked));
    ok(marcadas.length === 2 && marcadas.every(Boolean), 'la ventana trae las 2 incidencias del turno, elegidas');
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(p, '#ic-lista')) && /INGRESO DE TELÉFONO SIN PERMISO/.test(await texto(p, '#ic-lista')), '…con su tipo y de quién');
    ok(await p.isChecked('#ic-para input[data-para]') && !(await p.$('#ic-para [data-otros]')), 'el único correo del cliente ya elegido; el guardia no escribe otro');
    await p.uncheck('#ic-lista input[data-ic] >> nth=0');
    ok((await texto(p, '#ic-enviar')) === 'Enviar 1 incidencia', 'al quitar una: «Enviar 1 incidencia»');
    await p.click('#ic-todas');
    await p.fill('#ic-nota', 'Turno sin otras novedades.');
    ok(await sinLado(p), 'la ventana en un teléfono (390 px): nada se sale de lado');
    await p.screenshot({ path: path.join(__dirname, 'correo_caseta.png') });
    smtp.vaciar();
    await p.click('#ic-enviar');
    await toast(p, /Se enviaron 2 incidencias/);
    await esperar(100);
    const mi = smtp.mensajes[0] || {};
    ok(smtp.mensajes.length === 1 && mi.asunto === `Incidencias · Turno de día del ${hoy.split('-').reverse().join('/')} (2)` && ((mi.adjuntos || [])[0] || {}).nombre === `Incidencias_ATC_${hoy}.pdf` &&
       /Turno sin otras novedades/.test(mi.html), 'llega el correo: «' + mi.asunto + '», con el PDF y la nota');
    ok(await p.isHidden('#v-inc-correo'), 'la ventana se cierra sola');
    await p.click('#b-inc-correo');
    await p.waitForSelector('#ic-lista [data-ya]');
    ok((await p.$$('#ic-lista [data-ya]')).length === 2 && (await p.$$eval('#ic-lista input[data-ic]', l => l.every(i => !i.checked))) && /Ya se envió .* a seguridad@cliente-demo\.com/.test(await texto(p, '#ic-lista')),
       'al volver a abrirla, las dos dicen «✔ Ya se envió … a seguridad@cliente-demo.com» y no vienen elegidas');
    await p.click('#ic-enviar');
    ok(/Elige al menos una incidencia/.test(await texto(p, '#ic-err')), 'sin elegir ninguna no se manda');
    await p.click('#ic-cancelar');
    await p.context().close();

    // ── La caseta del administrador de la planta: también a un correo que escribe ──
    p = await pagina(b, PLANTA, 1100);
    await p.goto(ATC + 'accesos.html');
    await p.waitForSelector('#inc-correo-fila:not([hidden])', { timeout: 20000 });
    await p.click('#b-inc-correo');
    await p.waitForSelector('#ic-para [data-otros]');
    ok((await p.$$('#ic-lista [data-ya]')).length === 2 && await p.isChecked('#ic-para input[data-para]'), 'el administrador de la planta: las mismas incidencias (ve que ya se mandaron) y puede escribir otro correo');
    await p.check('#ic-lista input[data-ic] >> nth=0');
    await p.fill('#ic-para [data-otros]', 'compras@cliente-demo.com');
    smtp.vaciar();
    await p.click('#ic-enviar');
    await toast(p, /Se envió 1 incidencia/);
    await esperar(100);
    ok(smtp.mensajes.length === 1 && smtp.mensajes[0].para.sort().join() === 'compras@cliente-demo.com,seguridad@cliente-demo.com' && /ADMINISTRADOR DE PLANTA/.test(smtp.mensajes[0].html),
       'llega a los dos: el correo del cliente y el que escribió');
    await p.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  await smtp.cerrar();
  try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
  try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {}
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
