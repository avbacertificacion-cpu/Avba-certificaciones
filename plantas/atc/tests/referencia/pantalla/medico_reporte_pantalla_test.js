// EL REPORTE DEL TURNO DEL SERVICIO MÉDICO en las pantallas de ATC (medico.html «📋 Reporte del turno», js/reporte-medico.js, y
// reportes-medico.html; api/ReportesMedico.php; cuidado 44).
// Pedido del usuario: «necesito que el personal médico pueda subir un reporte muy sencillo que diga cantidad de TA tomadas en el
// turno, anote la cantidad y adjunte evidencia. La evidencia serán los reportes que ellos llenan a diario. Pueden ser varias hojas o
// varias fotografías. Y ese reporte lo tiene que ver el administrador de planta.»
// El servicio médico, en un teléfono de 390 px: el turno por omisión (el que acaba de terminar, si no han pasado 3 horas, o el que está en
// curso); lo que se revisa antes de mandar; la evidencia (varias fotos y un PDF; la foto grande se achica a 2000 px; quitar una hoja; la
// cámara); mandarlo y verlo «Recibido»; sin internet se queda en el equipo y se manda solo al volver la señal; si se corta a la mitad
// sigue con lo que falta (sin repetir hojas); el que no se acepta se corrige y se vuelve a mandar; «Quitar»; el aviso al salir.
// El administrador de la planta: el mosaico del menú, la lista con sus cifras (y las tomas que tiene el sistema de ese turno), las hojas
// en grande y los turnos sin reporte; Administración quita uno. El guardia no lo ve. Un turno sin tomas, sin evidencia.
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh). Hora fija: hoy a las 12:00, en la pantalla y en el servidor.
// Personas y hojas inventadas (rayas y recuadros).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { mkdirSync, writeFileSync } = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const ATC = 'http://localhost:8796/controlaccesos/';
const UP = '/tmp/ca-plantas/controlaccesos/uploads/accesos/';
const TMP = os.tmpdir() + '/ca-atc-medico-reporte';
const DIR = __dirname;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const atc = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 12:00:00`;
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(hoy, -1), ANTIER = dia(hoy, -2), HACE3 = dia(hoy, -3);
const dmy = f => f.split('-').reverse().join('/');
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const MEDICO = { token: 'tok-medico', rol: 'MEDICO', usuario: 'medico', nombre: 'ENF. LAURA MEDINA', llave_envio: llave('medico') };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const GUARDIA = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' };

// Las hojas de prueba (con GD): una foto grande (sin achicar), dos como las de un teléfono, un PDF y un archivo que no es evidencia
mkdirSync(TMP, { recursive: true });
const php = c => execSync(`php -r '${c}'`).toString();
const imagen = (archivo, w, h, r) => php(`$i = imagecreatetruecolor(${w}, ${h}); imagefill($i, 0, 0, imagecolorallocate($i, 252, 252, 248));
  $n = imagecolorallocate($i, ${r}, 40, 70); for ($y = 50; $y < ${h}; $y += 44) imageline($i, 30, $y, ${w} - 30, $y, $n);
  imagerectangle($i, 14, 14, ${w} - 15, ${h} - 15, $n); imagejpeg($i, "${archivo}", 86);`);
imagen(TMP + '/grande.jpg', 3000, 2250, 30);
imagen(TMP + '/hoja2.jpg', 1200, 1600, 160);
imagen(TMP + '/hoja3.jpg', 1100, 1500, 90);
writeFileSync(TMP + '/bitacora.pdf', '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
writeFileSync(TMP + '/notas.txt', 'esto no es evidencia');
const medida = archivo => php(`$s = getimagesize("${archivo}"); echo $s[0], "x", $s[1];`).trim();

let RESPONDER = true; const DIALOGOS = [];
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 844 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': AHORA });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${hoy}T12:00:00-06:00`));
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { DIALOGOS.push(d.message()); if (d.type() === 'confirm' && !RESPONDER) d.dismiss(); else d.accept(); });
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 15000 });
  return texto(p, '#toast');
}
async function ponerFecha(p, f) { await p.$eval('#rep-fecha', (e, v) => { e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, f); }
const hojasListas = (p, n) => p.waitForFunction(n => document.querySelectorAll('#rep-hojas .rep-h').length === n && !document.querySelector('#rep-hojas .rep-h.prep'), n, { timeout: 15000 });
const recibido = (p, re) => p.waitForFunction(r => [].some.call(document.querySelectorAll('#rep-lista [data-rep]'), x => new RegExp(r).test(x.textContent) && x.querySelector('.rep-est.ok')), re.source, { timeout: 20000 });
const reportes = q => atc(`SELECT COUNT(*) FROM medico_reportes ${q || ''}`);
const post = async (accion, tok, payload) => (await fetch(ATC + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();

(async () => {
  const b = await chromium.launch();
  try {
    // ═══ El turno por omisión: el que acaba de terminar (si no han pasado 3 horas) o el que está en curso ═══
    const po = await pagina(b, MEDICO), omision = {};
    for (const hora of ['06:15', '09:00', '18:00', '21:00']) {
      await po.clock.setFixedTime(new Date(`${hoy}T${hora}:00-06:00`));
      await po.goto(ATC + 'medico.html');
      await po.click('#b-rep');
      omision[hora] = await texto(po, '#rep-turno-tx');
    }
    await po.context().close();
    ok(omision['06:15'].includes('🌙 Turno de noche del ') && omision['06:15'].includes(dmy(AYER)) && omision['18:00'].includes('☀ Turno de día del ') && omision['18:00'].includes(dmy(hoy)),
       'a las 06:15 ofrece la noche que acaba de terminar y a las 18:00, el día: «' + omision['06:15'] + '» · «' + omision['18:00'] + '»');
    ok(omision['09:00'].includes('☀ Turno de día del ') && omision['09:00'].includes(dmy(hoy)) && omision['21:00'].includes('🌙 Turno de noche del ') && omision['21:00'].includes(dmy(hoy)),
       'más de 3 horas después, el que está en curso: a las 09:00 el de día y a las 21:00 el de noche');

    // ═══ El servicio médico, en un teléfono de 390 px ═══
    const p = await pagina(b, MEDICO);
    await p.goto(ATC + 'medico.html');
    await p.waitForSelector('#b-rep');
    ok(/cuántas TA tomaste y la foto de tus hojas/.test(await texto(p, '#b-rep-sub')), 'medico.html: el botón «Reporte del turno» arriba, con lo que pide');
    ok(await p.isHidden('#c-rep'), 'cerrado al abrir la página (la toma de tensión sigue igual)');
    await p.click('#b-rep');
    await p.waitForSelector('#c-rep:not([hidden])');
    ok(/^☀ Turno de día del .* de las 05:30 a las 17:30$/.test(await texto(p, '#rep-turno-tx')), 'el turno por omisión: ' + await texto(p, '#rep-turno-tx'));
    ok(await p.$eval('#rep-fecha', e => e.min && e.max), 'el día del turno: de hace 7 días a hoy');

    // Lo que se revisa antes de mandar
    await p.click('#rep-enviar');
    ok(/cuántas tomas de tensión arterial/.test(await texto(p, '#rep-err')), 'sin la cantidad no se manda: ' + await texto(p, '#rep-err'));
    await p.fill('#rep-cant', '3a5');
    ok(await p.inputValue('#rep-cant') === '35', 'la cantidad sólo acepta números');
    await p.click('#rep-enviar');
    ok(/Adjunta la evidencia/.test(await texto(p, '#rep-err')), 'con TA y sin evidencia no se manda: ' + await texto(p, '#rep-err'));

    // La evidencia: varias a la vez (la galería), quitar una y la cámara
    await p.setInputFiles('#rep-archivo', [TMP + '/grande.jpg', TMP + '/hoja2.jpg', TMP + '/bitacora.pdf', TMP + '/notas.txt']);
    await hojasListas(p, 3);
    ok(/notas\.txt» no se agregó/.test(await texto(p, '#rep-err')), 'un archivo que no es foto ni PDF no se agrega: ' + await texto(p, '#rep-err'));
    ok(/3 hojas/.test(await texto(p, '#rep-hojas-tx')) && (await p.$$('#rep-hojas img')).length === 2 && /PDF/.test(await texto(p, '#rep-hojas')), 'tres hojas: dos fotos y el PDF, cada una con su número');
    await p.click('#rep-hojas .rep-h:nth-child(2) .x');
    await hojasListas(p, 2);
    ok(/Hoja 2/.test(await texto(p, '#rep-hojas .rep-h:nth-child(2)')) && /PDF/.test(await texto(p, '#rep-hojas .rep-h:nth-child(2)')), '«×» quita una hoja y las demás se recorren');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/hoja3.jpg');                 // «📷 Tomar foto»: la cámara del teléfono
    await hojasListas(p, 3);
    ok(await p.$eval('#rep-archivo-foto', e => e.getAttribute('capture') === 'environment' && e.accept === 'image/*'), '«📷 Tomar foto» abre la cámara de atrás');

    // El turno: la noche de ayer
    await ponerFecha(p, AYER);
    await p.click('#rep-turnos [data-turno=N]');
    const tTurno = await texto(p, '#rep-turno-tx');
    ok(/Turno de noche del .* de las 17:30 a las 05:30 del /.test(tTurno), 'la noche de ayer, con sus horas: ' + tTurno);
    await p.fill('#rep-nota', 'La hoja de la madrugada se llenó aparte');
    await p.screenshot({ path: path.join(DIR, 'medico_reporte_form.png'), fullPage: true });
    await p.click('#rep-enviar');
    ok(/Reporte guardado: Turno de noche/.test(await toast(p, /Reporte (guardado|recibido)/)), 'mandado: «Reporte guardado… Se está enviando»');
    ok(await p.isHidden('#f-rep') && await p.isVisible('#rep-otro'), 'el formulario se cierra y queda «+ Hacer otro reporte»');
    await recibido(p, /35 TA/);
    ok(/✔ Recibido el /.test(await texto(p, '#rep-lista [data-rep]')), 'en «Reportes que mandaste»: «✔ Recibido»');
    ok(await p.evaluate(() => CA_REP_MED.pendientes()) === 0, 'ya no queda nada en el equipo');
    ok(/El último: Turno de noche del .* 35 TA/.test(await texto(p, '#b-rep-sub')), 'el botón dice el último: ' + await texto(p, '#b-rep-sub'));
    let f = atc(`SELECT fecha, turno, cantidad, esperados, nota, usuario_nombre FROM medico_reportes`).split('\t');
    ok(f[0] === AYER && f[1] === 'N' && f[2] === '35' && f[3] === '3' && /madrugada/.test(f[4]) && f[5] === 'ENF. LAURA MEDINA', 'en el servidor: la noche de ayer, 35 TA, 3 hojas, la nota y quién');
    const hs = atc('SELECT n, tipo, ruta FROM medico_reportes_archivos ORDER BY n').split('\n').map(l => l.split('\t'));
    ok(hs.length === 3 && hs[0][1] === 'jpg' && hs[1][1] === 'pdf' && hs[2][1] === 'jpg', 'sus tres hojas, en orden: foto, PDF, foto');
    ok(medida(UP + hs[0][2]) === '2000x1500', 'la foto grande la achicó el teléfono a 2000 px antes de mandarla (' + medida(UP + hs[0][2]) + ')');
    ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en 390 px nada se sale de lado');
    await p.waitForFunction(() => [].every.call(document.querySelectorAll('#rep-lista img'), i => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    ok((await p.$$('#rep-lista [data-rep] img')).length === 2, 'sus miniaturas (del servidor) se ven');
    await p.screenshot({ path: path.join(DIR, 'medico_reporte_enviado.png'), fullPage: true });

    // ── Sin internet: se queda en el equipo y se manda solo al volver la señal ──
    await p.context().setOffline(true);
    await p.click('#rep-otro');
    await ponerFecha(p, AYER);
    await p.click('#rep-turnos [data-turno=D]');
    await p.fill('#rep-cant', '12');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/hoja2.jpg');
    await hojasListas(p, 1);
    await p.click('#rep-enviar');
    ok(/Se manda solo al volver la señal/.test(await toast(p, /Reporte guardado/)), 'sin internet: «Se manda solo al volver la señal»');
    await p.waitForSelector('#rep-lista [data-local]');
    ok(/12 TA .*Por enviar: sin internet/.test(await texto(p, '#rep-lista [data-local]')), 'en la lista: «⏳ Por enviar: sin internet…»');
    ok(/Un reporte por enviar: se manda solo al volver la señal/.test(await texto(p, '#b-rep-sub')), 'el botón lo dice: ' + await texto(p, '#b-rep-sub'));
    ok(await p.evaluate(() => CA_REP_MED.pendientes()) === 1 && +reportes() === 1, 'está en el equipo, todavía no en el servidor');
    RESPONDER = false; DIALOGOS.length = 0;
    await p.click('#b-salir');
    ok(/Hay 1 reporte del turno por enviar en este equipo/.test(DIALOGOS[0] || ''), '«Salir» avisa que hay un reporte por enviar: ' + (DIALOGOS[0] || ''));
    RESPONDER = true;
    await p.context().setOffline(false);
    await recibido(p, /12 TA/);
    ok(+reportes(`WHERE cantidad = 12 AND fecha = '${AYER}' AND turno = 'D' AND esperados = 1`) === 1, 'volvió la señal: se mandó solo, con su hoja');
    ok(await p.evaluate(() => CA_REP_MED.pendientes()) === 0, 'y se borró del equipo');

    // ── Se corta a la mitad: sigue con lo que falta, sin repetir hojas ──
    let cortes = 0;
    await p.route('**/api/index.php', async (r) => {
      const d = r.request().postDataBuffer();
      if (d && cortes === 0 && d.includes('MED_REPORTE_ARCHIVO') && /name="n"\r\n\r\n2\r\n/.test(d.toString('latin1'))) { cortes++; return r.abort('connectionreset'); }
      return r.continue();
    });
    await p.click('#rep-otro');
    await ponerFecha(p, ANTIER);
    await p.click('#rep-turnos [data-turno=D]');
    await p.fill('#rep-cant', '20');
    await p.setInputFiles('#rep-archivo', [TMP + '/hoja2.jpg', TMP + '/hoja3.jpg', TMP + '/grande.jpg']);
    await hojasListas(p, 3);
    await p.click('#rep-enviar');
    await p.waitForFunction(() => /llegaron 1 de 3 hojas/.test((document.querySelector('#rep-lista [data-local]') || {}).textContent || ''), null, { timeout: 15000 });
    ok(cortes === 1, 'la hoja 2 se cortó: «⏳ Por enviar · llegaron 1 de 3 hojas»');
    await p.unroute('**/api/index.php');
    await p.evaluate(() => CA_REP_MED.enviar());
    await recibido(p, /20 TA/);
    const id20 = atc(`SELECT id FROM medico_reportes WHERE cantidad = 20`);
    ok(atc(`SELECT GROUP_CONCAT(n ORDER BY n) FROM medico_reportes_archivos WHERE reporte_id = ${id20}`) === '1,2,3', 'después siguió con las que faltaban: las 3 hojas, una sola vez cada una');

    // ── El servidor no lo acepta: «Corregir» lo regresa al formulario con sus hojas ──
    let rechazos = 0;
    await p.route('**/api/index.php', async (r) => {
      const d = r.request().postData() || '';
      if (rechazos === 0 && d.includes('MED_REPORTE_ENVIAR')) { rechazos++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'Ese turno todavía no empieza: elige el turno que acabas de terminar.' }) }); }
      return r.continue();
    });
    await p.click('#rep-otro');
    await ponerFecha(p, HACE3);
    await p.click('#rep-turnos [data-turno=N]');
    await p.fill('#rep-cant', '8');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/hoja3.jpg');
    await hojasListas(p, 1);
    await p.click('#rep-enviar');
    await p.waitForSelector('#rep-lista [data-local] .rep-est.mal', { timeout: 15000 });
    ok(/No se aceptó: Ese turno todavía no empieza/.test(await texto(p, '#rep-lista [data-local]')) && await p.isVisible('[data-corregir]') && await p.isVisible('[data-reintentar]') && await p.isVisible('[data-descartar]'),
       'no se aceptó: lo dice, con «Reintentar», «Corregir» y «Descartar»');
    ok(/Un reporte no se aceptó/.test(await texto(p, '#b-rep-sub')), 'el botón lo avisa: ' + await texto(p, '#b-rep-sub'));
    await p.unroute('**/api/index.php');
    await p.click('[data-corregir]');
    await p.waitForSelector('#f-rep:not([hidden])');
    await hojasListas(p, 1);
    ok(await p.inputValue('#rep-cant') === '8' && /Turno de noche/.test(await texto(p, '#rep-turno-tx')), '«Corregir»: el formulario con su turno, su cantidad y su hoja');
    await p.fill('#rep-cant', '9');
    await p.click('#rep-enviar');
    await recibido(p, /9 TA/);
    ok(+reportes(`WHERE fecha = '${HACE3}' AND turno = 'N' AND cantidad = 9 AND esperados = 1`) === 1 && +reportes('WHERE cantidad = 8') === 0, 'corregido y mandado: 9 TA (el de 8 nunca llegó)');

    // ── «Quitar» (quien lo mandó, en sus primeras 18 h) ──
    const antes = +reportes();
    await p.click(`#rep-lista [data-rep]:has-text("20 TA") [data-quitar-rep]`);
    ok(/Se quitó el reporte/.test(await toast(p, /Se quitó/)), 'el médico quita un reporte suyo');
    ok(+reportes() === antes - 1 && +reportes('WHERE cantidad = 20') === 0, 'en el servidor ya no está (sus hojas tampoco)');
    ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en 390 px nada se sale de lado (con la lista)');

    // ═══ El administrador de la planta (en la noche de ayer el sistema tiene, además, dos tomas por persona) ═══
    for (const [uid, nombre, hora] of [['med-rep-toma-1', 'VISITANTE UNO DE PRUEBA', '19:10:00'], ['med-rep-toma-2', 'VISITANTE DOS DE PRUEBA', '23:40:00']]) {
      const r = await post('MEDICO_REGISTRAR', 'tok-medico', { uid, nombre, sistolica: 118, diastolica: 76, capturado: AYER + ' ' + hora, origen: 'manual' });
      if (r.status !== 'success') ok(false, 'la toma de ' + nombre + ': ' + r.message);
    }
    const pl = await pagina(b, PLANTA, 1200);
    await pl.goto(ATC + 'index.html');
    await pl.waitForSelector('#m-rep-medico:not([hidden])');
    ok(/Reportes del servicio médico/.test(await texto(pl, '#m-rep-medico')), 'el menú del administrador de la planta: «Reportes del servicio médico»');
    await pl.click('#m-rep-medico');
    await pl.waitForSelector('#lista .rep');
    const n = (await pl.$$('#lista .rep')).length;
    ok(n === 3 && await texto(pl, '#r-reportes') === '3' && await texto(pl, '#r-ta') === '56', 'los 3 reportes de la semana y 56 TA (35 + 12 + 9)');
    const r35 = '#lista .rep:has-text("Turno de noche del"):has(.ta b:text-is("35"))';
    ok(/Reportó ENF\. LAURA MEDINA/.test(await texto(pl, r35)) && /madrugada/.test(await texto(pl, r35)), 'cada uno con quién lo mandó y su nota');
    ok(/En el sistema hay 2 tomas registradas en ese turno/.test(await texto(pl, r35)) && (await pl.$$eval('#lista .rep', l => l.filter(x => /En el sistema hay/.test(x.textContent)).length)) === 1,
       '…y, para comparar, las tomas que tiene el sistema de ese turno (2, las de «Servicio médico»)');
    ok((await pl.$$(r35 + ' .hoja')).length === 3 && (await pl.$$(r35 + ' a.hoja[href*="tipo=med_reporte"]')).length === 1, 'sus tres hojas (el PDF se abre aparte)');
    await pl.waitForFunction(() => [].every.call(document.querySelectorAll('#lista img'), i => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    // De los 14 turnos de la semana, 2 no han terminado (los de hoy) y 3 tienen su reporte
    ok(await texto(pl, '#r-sin') === '9' && await texto(pl, '#t-sin') === 'Turnos sin reporte: 9', 'los turnos que ya terminaron sin reporte: ' + await texto(pl, '#t-sin'));
    ok(!(await pl.$('#lista [data-quitar]')), 'el administrador de la planta no los quita');
    await pl.click(r35 + ' [data-ver]');
    await pl.waitForFunction(() => { const i = document.getElementById('v-img'); return !document.getElementById('visor').hidden && i.complete && i.naturalWidth > 0; });
    ok(/Hoja 1 de 3 · 35 TA/.test(await texto(pl, '#v-tx')), 'la hoja en grande: ' + await texto(pl, '#v-tx'));
    await pl.click('#v-sig');
    await pl.waitForFunction(() => /Hoja 3 de 3/.test(document.getElementById('v-tx').textContent));
    ok(true, '«›» pasa a la siguiente foto del reporte (la hoja 3: el PDF se salta)');
    await pl.screenshot({ path: path.join(DIR, 'reportes_medico_visor.png') });
    await pl.keyboard.press('Escape');
    ok(await pl.isHidden('#visor'), 'Esc la cierra');
    await pl.selectOption('#f-turno', 'N');
    await pl.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 2);
    ok((await pl.$$eval('#lista .rep .t', l => l.map(x => x.textContent))).every(t => /Turno de noche/.test(t)), 'sólo los turnos de noche');
    await pl.selectOption('#f-turno', '');
    await pl.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 3);
    await pl.screenshot({ path: path.join(DIR, 'reportes_medico_planta.png'), fullPage: true });
    const pl390 = await pagina(b, PLANTA, 390);
    await pl390.goto(ATC + 'reportes-medico.html');
    await pl390.waitForSelector('#lista .rep');
    ok(await pl390.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en un teléfono de 390 px nada se sale de lado');
    await pl390.screenshot({ path: path.join(DIR, 'reportes_medico_telefono.png'), fullPage: true });

    // ═══ Administración AVBA: quita uno ═══
    const ad = await pagina(b, ADMIN, 1200);
    await ad.goto(ATC + 'reportes-medico.html');
    await ad.waitForSelector('#lista [data-quitar]');
    await ad.click('#lista .rep:has(.ta b:text-is("12")) [data-quitar]');
    ok(/Se quitó el reporte/.test(await toast(ad, /Se quitó/)) && +reportes('WHERE cantidad = 12') === 0, 'Administración AVBA quita un reporte');
    await ad.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 2);

    // ═══ El guardia no lo ve; el médico que abre la página de la planta va a la suya ═══
    const g = await pagina(b, GUARDIA, 390);
    await g.goto(ATC + 'reportes-medico.html');
    await g.waitForSelector('#sin-permiso:not([hidden])');
    ok(await g.isHidden('#todo'), 'el guardia no ve los reportes del servicio médico');
    const pm = await pagina(b, MEDICO, 390);
    await pm.goto(ATC + 'reportes-medico.html');
    await pm.waitForURL(/medico\.html$/);
    ok(true, 'el servicio médico que abre la página de la planta va a la suya (medico.html)');

    // ═══ Un turno sin tomas (sin evidencia), con la lista de reportes vacía ═══
    atc('DELETE FROM medico_reportes_archivos; DELETE FROM medico_reportes');
    const pa = await pagina(b, MEDICO, 390);
    await pa.goto(ATC + 'medico.html');
    await pa.click('#b-rep');
    await ponerFecha(pa, AYER);
    await pa.click('#rep-turnos [data-turno=D]');
    await pa.fill('#rep-cant', '0');
    await pa.click('#rep-enviar');
    await recibido(pa, /0 TA/);
    ok(atc('SELECT COUNT(*) FROM medico_reportes WHERE cantidad = 0 AND esperados = 0') === '1', 'ATC: el servicio médico manda su reporte (0 TA, sin evidencia)');
    const pla = await pagina(b, PLANTA, 1200);
    await pla.goto(ATC + 'reportes-medico.html');
    await pla.waitForSelector('#lista .rep');
    ok((await pla.$$('#lista .rep')).length === 1 && /Sin evidencia \(no hubo tomas\)/.test(await texto(pla, '#lista .rep')), 'la planta de ATC lo ve (sólo el suyo: cada planta con su base)');
  } catch (e) { fallas++; console.log('FALLA', e.stack || e); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
