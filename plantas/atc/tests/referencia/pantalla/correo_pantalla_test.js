// EL ENVÍO POR CORREO en las pantallas (api/Correo.php, js/correo.js; cuidado 43). Pedido del usuario: «Vamos a implementar el envío
// de carnets por correo electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó… Lo mismo para el
// perfil de guardia. Ellos también deben poder enviar el reporte de incidencias al terminar su turno… Ellos puedan seleccionar las
// incidencias que desean reportar y enviarla a un correo que nos proporcionen». Contra las dos plantas (plantas.sh), con un servidor
// de correo de PRUEBA (smtp_falso.mjs) y el correo del «Sistema de Gestión» armado como en el hosting. Personas y correos inventados:
//  · Cuentas (Administración AVBA): «✉ Correos del cliente»: de qué correo salen, agregar uno, mandar una prueba, los últimos envíos.
//  · La caseta (el guardia): «✉ Enviar por correo» en las incidencias del turno: elegir cuáles y a quién; las ya mandadas, marcadas.
//  · Carnets de ingreso (la planta y el auxiliar): «📄 PDF» y «✉ Enviar por correo» con lo que se preparó.
//  · En un teléfono de 390 px nada se sale de lado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const PUERTO_SMTP = 2527, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ahoraMx = (min = 0) => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
const esperar = ms => new Promise(r => setTimeout(r, ms));
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
// El guardia del turno que va corriendo (el turno de una incidencia es el del reloj: día 05:30–17:30, noche 17:30–05:30): así pasa a cualquier hora
const HM = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Mexico_City', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
const DE_DIA = HM >= '06:00' && HM < '17:30';
const GUARDIA = DE_DIA ? { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' }
                       : { token: 'tok-noche1', rol: 'ACCESOS', usuario: 'noche1', nombre: 'CASETA PUNTO 1 NOCHE', turno: 'N' };

async function pagina(b, raiz, s, ancho = 1100) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 860 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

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
    // La gente (CDU) y dos incidencias del turno del guardia
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'CONSTRUCTORA DEMO' });
    await post(CDU, 'ACCESO_INCIDENCIA', GUARDIA.token, { uid: 'cp-inc-1', incidencia: 'TELEFONO', detalle: 'Celular sin permiso, se guardó en el locker', capturado: ahoraMx(25), lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
    await post(CDU, 'ACCESO_INCIDENCIA', GUARDIA.token, { uid: 'cp-inc-2', incidencia: 'CONDUCTA', detalle: 'Discutió en la fila', capturado: ahoraMx(15), lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });

    // ── Cuentas: «✉ Correos del cliente» ──
    let p = await pagina(b, CDU, ADMIN, 390);
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('#co-estado [data-co-ok]');
    ok(/Los correos salen de certificaciones@avba\.com\.mx/.test(await texto(p, '#co-estado')) && /Sistema de Gestión/.test(await texto(p, '#co-estado')),
       'Cuentas: «Los correos salen de certificaciones@avba.com.mx (el correo del Sistema de Gestión…)»');
    {
      const t = await texto(p, '#co-planta'), h = await p.getAttribute('#co-ir-atc', 'href');
      ok(/sólo de la planta CDU/.test(t) && /planta ATC se agregan en su propia pantalla de Cuentas/.test(t) && /\/controlaccesos\/cuentas\.html$/.test(h || '')
         && /Planta CDU/.test(await texto(p, '#c-correos h2')),
         'Cuentas CDU: la lista dice que es sólo de la planta CDU, con «Ir a Cuentas de la planta ATC»');
    }
    await p.waitForSelector('#co-lista [data-co-vacio]');
    await p.fill('#co-correo', 'seguridad@cliente-demo.com'); await p.fill('#co-nombre', 'Seguridad del cliente');
    await p.click('#b-co-agregar');
    await p.waitForSelector('#co-lista [data-co]');
    ok(/Seguridad del cliente/.test(await texto(p, '#co-lista')) && /seguridad@cliente-demo\.com/.test(await texto(p, '#co-lista')) && /Agregado el .* por ADMINISTRACION/.test(await texto(p, '#co-lista')),
       'agrega el correo del cliente (con su nombre, cuándo y quién)');
    smtp.vaciar();
    await p.click('[data-co-probar]');
    await p.waitForFunction(() => /Se mandó el correo de prueba/.test(document.getElementById('toast').textContent));
    await esperar(100);
    ok(smtp.mensajes.length === 1 && smtp.mensajes[0].para.join() === 'seguridad@cliente-demo.com' && smtp.mensajes[0].de === DE, '«Mandar prueba»: llega el correo de prueba');
    await p.click('#co-envios summary');
    await p.waitForSelector('#co-envios-l [data-envio=enviado]');
    ok(/Correo de prueba/.test(await texto(p, '#co-envios-l')) && /✔ Enviado/.test(await texto(p, '#co-envios-l')), '«Últimos envíos»: el correo de prueba, enviado');
    ok(await sinLado(p), 'Cuentas en un teléfono (390 px): nada se sale de lado');
    await (await p.$('#c-correos')).screenshot({ path: path.join(__dirname, 'correo_cuentas.png') });
    await p.context().close();

    // ── La caseta: el guardia manda las incidencias del turno ──
    p = await pagina(b, CDU, GUARDIA, 390);
    await p.goto(CDU + 'accesos.html');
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
    await p.waitForFunction(() => /Se enviaron 2 incidencias/.test(document.getElementById('toast').textContent), null, { timeout: 15000 });
    await esperar(100);
    const mi = smtp.mensajes[0] || {};
    ok(smtp.mensajes.length === 1 && /^Incidencias · Planta CDU · Turno de/.test(mi.asunto) && (mi.adjuntos || [])[0] && /Turno sin otras novedades/.test(mi.html),
       'llega el correo: «' + mi.asunto + '», con el PDF y la nota');
    ok(await p.isHidden('#v-inc-correo'), 'la ventana se cierra sola');
    await p.click('#b-inc-correo');
    await p.waitForSelector('#ic-lista [data-ya]');
    ok((await p.$$('#ic-lista [data-ya]')).length === 2 && (await p.$$eval('#ic-lista input[data-ic]', l => l.every(i => !i.checked))) && /Ya se envió .* a seguridad@cliente-demo\.com/.test(await texto(p, '#ic-lista')),
       'al volver a abrirla, las dos dicen «✔ Ya se envió … a seguridad@cliente-demo.com» y no vienen elegidas');
    await p.click('#ic-enviar');
    ok(/Elige al menos una incidencia/.test(await texto(p, '#ic-err')), 'sin elegir ninguna no se manda');
    await p.click('#ic-cancelar');
    await p.context().close();

    // ── Carnets de ingreso: la planta (PDF y correo, también a un correo que escribe) ──
    p = await pagina(b, CDU, PLANTA);
    await p.goto(CDU + 'carnets.html');
    await p.waitForSelector('#controles:not([hidden])');
    await p.click('#opciones input[value=todos]');
    await p.click('#b-preparar');
    await p.waitForSelector('#b-correo:not([hidden])', { timeout: 20000 });
    ok(await p.isVisible('#b-pdf'), 'carnets listos: «📄 PDF» y «✉ Enviar por correo» junto a «🖨 Imprimir»');
    const [ventana] = await Promise.all([p.context().waitForEvent('page'), p.click('#b-pdf')]);
    await p.waitForSelector('#a-pdf');
    const url = await p.getAttribute('#a-pdf', 'href');
    const rp = await fetch(CDU + url);
    ok(rp.status === 200 && rp.headers.get('content-type') === 'application/pdf' && /tipo=carnets/.test(url), '«📄 PDF»: abre el PDF del servidor (' + url.split('&')[1] + ')');
    await ventana.close().catch(() => {});
    await p.click('#b-correo');
    await p.waitForSelector('#co-para input[data-para]');
    ok(/los 2 carnets que preparaste \(1 hoja/.test(await texto(p, '#co-que')) && await p.$('#co-para [data-otros]'), 'la planta: «Se manda un PDF con los 2 carnets…» y puede escribir otro correo');
    await p.fill('#co-para [data-otros]', 'compras@cliente-demo.com');
    smtp.vaciar();
    await p.click('#b-co-enviar');
    await p.waitForFunction(() => /Se enviaron 2 carnets/.test(document.getElementById('toast').textContent), null, { timeout: 20000 });
    await esperar(100);
    const mc = smtp.mensajes[0] || {};
    ok(smtp.mensajes.length === 1 && mc.para.sort().join() === 'compras@cliente-demo.com,seguridad@cliente-demo.com' && /^Carnets de ingreso · Planta CDU/.test(mc.asunto) &&
       ((mc.adjuntos || [])[0] || {}).nombre.startsWith('Carnets_de_ingreso_CDU_'), 'llega el correo con el PDF de los carnets a los dos correos: «' + mc.asunto + '»');
    ok(await p.isHidden('#c-correo'), 'la tarjeta del correo se cierra sola');
    await p.context().close();

    // ── El auxiliar (CDU, en su teléfono): sólo elige de los correos del cliente ──
    await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.pantalla', nombre: 'AUXILIAR DE PANTALLA', rol: 'AUXILIAR', password: 'clave-auxiliar-7' });
    const tAux = (await post(CDU, 'LOGIN', '', { usuario: 'aux.pantalla', password: 'clave-auxiliar-7' })).token;
    p = await pagina(b, CDU, { token: tAux, rol: 'AUXILIAR', usuario: 'aux.pantalla', nombre: 'AUXILIAR DE PANTALLA' }, 390);
    await p.goto(CDU + 'carnets.html?ids=0287');
    await p.waitForSelector('#b-correo:not([hidden])', { timeout: 20000 });
    await p.click('#b-correo');
    await p.waitForSelector('#co-para input[data-para]');
    ok(!(await p.$('#co-para [data-otros]')) && await p.isChecked('#co-para input[data-para]'), 'el auxiliar: el correo del cliente (el que se eligió la última vez en este equipo… o el único) y no escribe otro');
    smtp.vaciar();
    await p.click('#b-co-enviar');
    await p.waitForFunction(() => /Se envió 1 carnet/.test(document.getElementById('toast').textContent), null, { timeout: 20000 });
    ok(await sinLado(p), 'carnets en un teléfono (390 px): nada se sale de lado');
    await p.screenshot({ path: path.join(__dirname, 'correo_carnets.png') });
    await p.context().close();

    // ── ATC: los correos del cliente también (cada planta los suyos); sin carnets de ingreso ──
    p = await pagina(b, ATC, ADMIN);
    await p.goto(ATC + 'cuentas.html');
    await p.waitForSelector('#co-estado [data-co-ok]');
    await p.waitForSelector('#co-lista [data-co-vacio]');
    {
      const t = await texto(p, '#co-planta'), h = await p.getAttribute('#co-ir-cdu', 'href');
      ok(/sólo de la planta ATC/.test(t) && /\/controlaccesos-cdu\/cuentas\.html$/.test(h || '') && /Planta ATC/.test(await texto(p, '#c-correos h2')),
         'ATC: «✉ Correos del cliente · Planta ATC» en Cuentas, con su propia lista (vacía) y «Ir a Cuentas de la planta CDU»');
    }
    await p.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  await smtp.cerrar();
  try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
  try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {}
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
