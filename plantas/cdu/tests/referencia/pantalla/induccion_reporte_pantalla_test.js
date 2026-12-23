// EL REPORTE DE LAS INDUCCIONES en pantalla (inducciones.html con js/reporte-induccion.js, y reportes-induccion.html;
// api/ReportesInduccion.php; perfil INDUCCION; cuidado 49). Contra la planta CDU (plantas.sh). Listas inventadas (rayas y recuadros).
// Pedido del usuario (19/12/2026): «Vamos a habilitar un perfil para inducciones. En este perfil, la persona, el encargado de dar los
// cursos de inducción, va a anotar el número de inducciones y va a tomar la evidencia fotográfica de las listas. Es algo similar a lo
// que se hace en servicio médico.»
// Administración crea la cuenta en Cuentas (con su nota). El encargado, en un teléfono de 390 px: entra con su usuario y llega a su
// pantalla; lo que se revisa antes de mandar, la evidencia (varias fotos y un PDF; la foto grande se achica a 2000 px; quitar una; la
// cámara), el día, mandarlo y verlo «Recibido»; otro reporte del mismo día (otro grupo) con su aviso; sin internet se queda en el
// equipo y se manda solo al volver la señal; si se corta a la mitad sigue con lo que falta; el que no se acepta se corrige; «Quitar»;
// el aviso al salir. El administrador de la planta: el mosaico del menú, la lista con sus cifras, las listas en grande y la base de
// ingreso de cada día; Administración quita uno; un día sin inducciones (0 personas) se manda sin evidencia y la planta lo ve así. El
// guardia no lo ve; el encargado que abre otra página va a la suya.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { mkdirSync, writeFileSync } = require('fs');
const path = require('path');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const UP = '/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/';
const TMP = require('os').tmpdir() + '/ca-cdu-induccion-reporte-pant';
const DIR = __dirname;
const PASS = 'clave-induccion-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const cdu = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(hoy, -1), ANTIER = dia(hoy, -2), HACE3 = dia(hoy, -3);
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const GUARDIA = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' };

// Las listas de prueba (con GD): una foto grande (sin achicar), dos como las de un teléfono, un PDF y un archivo que no es evidencia
mkdirSync(TMP, { recursive: true });
const php = c => execSync(`php -r '${c}'`).toString();
const imagen = (archivo, w, h, r) => php(`$i = imagecreatetruecolor(${w}, ${h}); imagefill($i, 0, 0, imagecolorallocate($i, 252, 252, 248));
  $n = imagecolorallocate($i, ${r}, 40, 70); for ($y = 50; $y < ${h}; $y += 44) imageline($i, 30, $y, ${w} - 30, $y, $n);
  imagerectangle($i, 14, 14, ${w} - 15, ${h} - 15, $n); imagejpeg($i, "${archivo}", 86);`);
imagen(TMP + '/grande.jpg', 3000, 2250, 30);
imagen(TMP + '/lista2.jpg', 1200, 1600, 160);
imagen(TMP + '/lista3.jpg', 1100, 1500, 90);
writeFileSync(TMP + '/listas.pdf', '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
writeFileSync(TMP + '/notas.txt', 'esto no es evidencia');
const medida = archivo => php(`$s = getimagesize("${archivo}"); echo $s[0], "x", $s[1];`).trim();

let RESPONDER = true; const DIALOGOS = [];
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 844 }, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { DIALOGOS.push(d.message()); if (d.type() === 'confirm' && !RESPONDER) d.dismiss(); else d.accept(); });
  return p;
}
async function entrar(b, usuario) {
  const p = await pagina(b, null);
  await p.goto(CDU + 'login.html');
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', PASS);
  await Promise.all([p.waitForURL(/inducciones\.html/, { timeout: 10000 }), p.click('#b-login')]);
  await p.waitForSelector('#c-rep');
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 15000 });
  return texto(p, '#toast');
}
async function ponerFecha(p, f) { await p.$eval('#rep-fecha', (e, v) => { e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, f); }
const hojasListas = (p, n) => p.waitForFunction(n => document.querySelectorAll('#rep-hojas .rep-h').length === n && !document.querySelector('#rep-hojas .rep-h.prep'), n, { timeout: 15000 });
const recibido = (p, re) => p.waitForFunction(r => [].some.call(document.querySelectorAll('#rep-lista [data-rep]'), x => new RegExp(r).test(x.textContent) && x.querySelector('.rep-est.ok')), re.source, { timeout: 20000 });
const reportes = q => cdu(`SELECT COUNT(*) FROM induccion_reportes ${q || ''}`);

(async () => {
  const b = await chromium.launch();
  try {
    // ═══ Administración crea la cuenta en Cuentas ═══
    const ad0 = await pagina(b, ADMIN, 1200);
    await ad0.goto(CDU + 'cuentas.html');
    await ad0.waitForSelector('#c-rol option[value="INDUCCION"]', { state: 'attached', timeout: 8000 }).catch(() => {});
    ok(await ad0.$('#c-rol option[value="INDUCCION"]') !== null, 'Cuentas ofrece el perfil «Inducciones»');
    await ad0.click('#b-nueva');
    await ad0.selectOption('#c-rol', 'INDUCCION');
    ok(await ad0.isVisible('#nota-ind') && /foto de las listas/.test(await texto(ad0, '#nota-ind')) && await ad0.isHidden('#campos-guardia'), 'con su nota (cuántas personas y la foto de las listas) y sin turno');
    await ad0.fill('#c-nombre', 'ING. SOFIA RANGEL DE PRUEBA'); await ad0.fill('#c-usuario', 'induccion'); await ad0.fill('#c-pass', PASS);
    await ad0.click('#b-guardar');
    await ad0.waitForFunction(() => /induccion/.test(document.getElementById('lista').textContent), null, { timeout: 8000 });
    ok(/Inducciones · reporte de los cursos/.test(await texto(ad0, '#lista')), 'la lista dice su perfil');
    await ad0.context().close();

    // ═══ El encargado, en un teléfono de 390 px ═══
    const p = await entrar(b, 'induccion');
    ok(true, 'entra con su usuario y llega directo a su pantalla (inducciones.html)');
    ok(/ING\. SOFIA RANGEL DE PRUEBA/.test(await texto(p, '#hola')), 'arriba dice quién es: ' + await texto(p, '#hola'));
    ok(await p.isHidden('#b-menu'), 'sin flecha al menú (no tiene otra pantalla)');
    ok(await p.isVisible('#f-rep') && await p.getAttribute('#rep-dias [data-dia="0"]', 'aria-checked') === 'true', 'el formulario abierto, con «Hoy» elegido');
    ok(/📅 /.test(await texto(p, '#rep-dia-tx')) && await p.$eval('#rep-fecha', e => e.min && e.max), 'el día en palabras; «u otro día» de hace 7 días a hoy');

    // Lo que se revisa antes de mandar
    await p.click('#rep-enviar');
    ok(/cuántas personas tomaron la inducción/.test(await texto(p, '#rep-err')), 'sin la cantidad no se manda: ' + await texto(p, '#rep-err'));
    await p.fill('#rep-cant', '2a4');
    ok(await p.inputValue('#rep-cant') === '24', 'la cantidad sólo acepta números');
    await p.click('#rep-enviar');
    ok(/Adjunta la evidencia/.test(await texto(p, '#rep-err')), 'con personas y sin la foto de las listas no se manda: ' + await texto(p, '#rep-err'));

    // La evidencia: varias a la vez (la galería), quitar una y la cámara
    await p.setInputFiles('#rep-archivo', [TMP + '/grande.jpg', TMP + '/lista2.jpg', TMP + '/listas.pdf', TMP + '/notas.txt']);
    await hojasListas(p, 3);
    ok(/notas\.txt» no se agregó/.test(await texto(p, '#rep-err')), 'un archivo que no es foto ni PDF no se agrega: ' + await texto(p, '#rep-err'));
    ok(/3 fotos/.test(await texto(p, '#rep-hojas-tx')) && (await p.$$('#rep-hojas img')).length === 2 && /PDF/.test(await texto(p, '#rep-hojas')), 'tres: dos fotos y el PDF, cada una con su número («Lista 1»…)');
    await p.click('#rep-hojas .rep-h:nth-child(2) .x');
    await hojasListas(p, 2);
    ok(/Lista 2/.test(await texto(p, '#rep-hojas .rep-h:nth-child(2)')) && /PDF/.test(await texto(p, '#rep-hojas .rep-h:nth-child(2)')), '«×» quita una y las demás se recorren');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/lista3.jpg');                 // «📷 Tomar foto»: la cámara del teléfono
    await hojasListas(p, 3);
    ok(await p.$eval('#rep-archivo-foto', e => e.getAttribute('capture') === 'environment' && e.accept === 'image/*'), '«📷 Tomar foto» abre la cámara de atrás');

    // El día: ayer
    await p.click('#rep-dias [data-dia="1"]');
    ok(await p.inputValue('#rep-fecha') === AYER && await p.getAttribute('#rep-dias [data-dia="1"]', 'aria-checked') === 'true', '«Ayer» pone la fecha de ayer');
    await p.fill('#rep-nota', 'Grupo de la mañana, contratistas de montaje');
    await p.screenshot({ path: path.join(DIR, 'induccion_reporte_form.png'), fullPage: true });
    await p.click('#rep-enviar');
    ok(/Reporte guardado: .* 24 personas/.test(await toast(p, /Reporte (guardado|recibido)/)), 'mandado: «Reporte guardado… Se está enviando»');
    ok(await p.isHidden('#f-rep') && await p.isVisible('#rep-otro'), 'el formulario se cierra y queda «+ Hacer otro reporte»');
    await recibido(p, /24 personas/);
    ok(/✔ Recibido el /.test(await texto(p, '#rep-lista [data-rep]')), 'en «Reportes que mandaste»: «✔ Recibido»');
    ok(await p.evaluate(() => CA_REP_IND.pendientes()) === 0, 'ya no queda nada en el equipo');
    ok(/El último: .* 24 personas/.test(await texto(p, '#rep-estado')), 'arriba dice el último: ' + await texto(p, '#rep-estado'));
    let f = cdu(`SELECT fecha, cantidad, esperados, nota, usuario_nombre FROM induccion_reportes`).split('\t');
    ok(f[0] === AYER && f[1] === '24' && f[2] === '3' && /montaje/.test(f[3]) && f[4] === 'ING. SOFIA RANGEL DE PRUEBA', 'en el servidor: ayer, 24 personas, 3 fotos, la nota y quién');
    const hs = cdu('SELECT n, tipo, ruta FROM induccion_reportes_archivos ORDER BY n').split('\n').map(l => l.split('\t'));
    ok(hs.length === 3 && hs[0][1] === 'jpg' && hs[1][1] === 'pdf' && hs[2][1] === 'jpg', 'sus tres listas, en orden: foto, PDF, foto');
    ok(medida(UP + hs[0][2]) === '2000x1500', 'la foto grande la achicó el teléfono a 2000 px antes de mandarla (' + medida(UP + hs[0][2]) + ')');
    ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en 390 px nada se sale de lado');
    await p.waitForFunction(() => [].every.call(document.querySelectorAll('#rep-lista img'), i => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    ok((await p.$$('#rep-lista [data-rep] img')).length === 2, 'sus miniaturas (del servidor) se ven');

    // ── Otro reporte del mismo día (otro grupo): el aviso lo dice y se guarda aparte ──
    await p.click('#rep-otro');
    await p.click('#rep-dias [data-dia="1"]');
    await p.waitForSelector('#rep-ya:not([hidden])');
    ok(/Ya mandaste un reporte de ese día \(24 personas\)\. Si es otro grupo, mándalo/.test(await texto(p, '#rep-ya')), 'el aviso: ' + await texto(p, '#rep-ya'));
    await p.fill('#rep-cant', '6');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/lista2.jpg');
    await hojasListas(p, 1);
    await p.click('#rep-enviar');
    await recibido(p, /6 personas/);
    ok(+reportes(`WHERE fecha = '${AYER}'`) === 2, 'dos reportes del mismo día (un grupo cada uno)');
    await p.screenshot({ path: path.join(DIR, 'induccion_reporte_enviado.png'), fullPage: true });

    // ── Sin internet: se queda en el equipo y se manda solo al volver la señal ──
    await p.context().setOffline(true);
    await p.click('#rep-otro');
    await p.click('#rep-dias [data-dia="0"]');
    await p.fill('#rep-cant', '12');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/lista2.jpg');
    await hojasListas(p, 1);
    await p.click('#rep-enviar');
    ok(/Se manda solo al volver la señal/.test(await toast(p, /Reporte guardado/)), 'sin internet: «Se manda solo al volver la señal»');
    await p.waitForSelector('#rep-lista [data-local]');
    ok(/12 personas .*Por enviar: sin internet/.test(await texto(p, '#rep-lista [data-local]')), 'en la lista: «⏳ Por enviar: sin internet…»');
    ok(await p.evaluate(() => CA_REP_IND.pendientes()) === 1 && +reportes('WHERE cantidad = 12') === 0, 'está en el equipo, todavía no en el servidor');
    RESPONDER = false; DIALOGOS.length = 0;
    await p.click('#b-salir');
    ok(/Un reporte todavía no se manda/.test(DIALOGOS[0] || ''), '«Salir» avisa que hay un reporte por enviar: ' + (DIALOGOS[0] || ''));
    RESPONDER = true;
    await p.context().setOffline(false);
    await recibido(p, /12 personas/);
    ok(+reportes(`WHERE cantidad = 12 AND fecha = '${hoy}' AND esperados = 1`) === 1, 'volvió la señal: se mandó solo, con su foto');
    ok(await p.evaluate(() => CA_REP_IND.pendientes()) === 0, 'y se borró del equipo');

    // ── Se corta a la mitad: sigue con lo que falta, sin repetir fotos ──
    let cortes = 0;
    await p.route('**/api/index.php', async (r) => {
      const d = r.request().postDataBuffer();
      if (d && cortes === 0 && d.includes('IND_REPORTE_ARCHIVO') && /name="n"\r\n\r\n2\r\n/.test(d.toString('latin1'))) { cortes++; return r.abort('connectionreset'); }
      return r.continue();
    });
    await p.click('#rep-otro');
    await ponerFecha(p, ANTIER);
    await p.fill('#rep-cant', '20');
    await p.setInputFiles('#rep-archivo', [TMP + '/lista2.jpg', TMP + '/lista3.jpg', TMP + '/grande.jpg']);
    await hojasListas(p, 3);
    await p.click('#rep-enviar');
    await p.waitForFunction(() => /llegaron 1 de 3/.test((document.querySelector('#rep-lista [data-local]') || {}).textContent || ''), null, { timeout: 15000 });
    ok(cortes === 1, 'la foto 2 se cortó: «⏳ … llegaron 1 de 3»');
    await p.unroute('**/api/index.php');
    await p.evaluate(() => CA_REP_IND.enviar());
    await recibido(p, /20 personas/);
    const id20 = cdu(`SELECT id FROM induccion_reportes WHERE cantidad = 20`);
    ok(cdu(`SELECT GROUP_CONCAT(n ORDER BY n) FROM induccion_reportes_archivos WHERE reporte_id = ${id20}`) === '1,2,3', 'después siguió con las que faltaban: las 3, una sola vez cada una');

    // ── El servidor no lo acepta: «Corregir» lo regresa al formulario con sus fotos ──
    let rechazos = 0;
    await p.route('**/api/index.php', async (r) => {
      const d = r.request().postData() || '';
      if (rechazos === 0 && d.includes('IND_REPORTE_ENVIAR')) { rechazos++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'Sólo se reportan las inducciones de los últimos 7 días.' }) }); }
      return r.continue();
    });
    await p.click('#rep-otro');
    await ponerFecha(p, HACE3);
    await p.fill('#rep-cant', '8');
    await p.setInputFiles('#rep-archivo-foto', TMP + '/lista3.jpg');
    await hojasListas(p, 1);
    await p.click('#rep-enviar');
    await p.waitForSelector('#rep-lista [data-local] .rep-est.mal', { timeout: 15000 });
    ok(/No se aceptó: Sólo se reportan/.test(await texto(p, '#rep-lista [data-local]')) && await p.isVisible('[data-corregir]') && await p.isVisible('[data-reintentar]') && await p.isVisible('[data-descartar]'),
       'no se aceptó: lo dice, con «Reintentar», «Corregir» y «Descartar»');
    ok(/Un reporte no se aceptó/.test(await texto(p, '#rep-estado')), 'arriba lo avisa: ' + await texto(p, '#rep-estado'));
    await p.unroute('**/api/index.php');
    await p.click('[data-corregir]');
    await p.waitForSelector('#f-rep:not([hidden])');
    await hojasListas(p, 1);
    ok(await p.inputValue('#rep-cant') === '8' && await p.inputValue('#rep-fecha') === HACE3, '«Corregir»: el formulario con su día, su cantidad y su foto');
    await p.fill('#rep-cant', '9');
    await p.click('#rep-enviar');
    await recibido(p, /9 personas/);
    ok(+reportes(`WHERE fecha = '${HACE3}' AND cantidad = 9 AND esperados = 1`) === 1 && +reportes('WHERE cantidad = 8') === 0, 'corregido y mandado: 9 personas (el de 8 nunca llegó)');

    // ── «Quitar» (quien lo mandó, en sus primeras 18 h) ──
    const antes = +reportes();
    await p.click(`#rep-lista [data-rep]:has-text("20 personas") [data-quitar-rep]`);
    ok(/Se quitó el reporte/.test(await toast(p, /Se quitó/)), 'el encargado quita un reporte suyo');
    ok(+reportes() === antes - 1 && +reportes('WHERE cantidad = 20') === 0, 'en el servidor ya no está (sus fotos tampoco)');
    ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en 390 px nada se sale de lado (con la lista)');

    // ── El encargado que abre otra página va a la suya ──
    for (const pg of ['index.html', 'accesos.html', 'personal.html', 'reportes-induccion.html', 'tablero.html']) {
      await p.goto(CDU + pg);
      await p.waitForURL(/inducciones\.html$/, { timeout: 8000 }).catch(() => {});
      ok(/inducciones\.html$/.test(p.url()), `abre ${pg} y lo manda a inducciones.html`);
    }

    // ═══ El administrador de la planta ═══
    // Mientras la base de ingreso no trae inducciones (todavía no se carga el Excel), no hay con qué comparar
    const sinBase = await pagina(b, PLANTA, 390);
    await sinBase.goto(CDU + 'reportes-induccion.html');
    await sinBase.waitForSelector('#lista .rep');
    ok((await sinBase.$$('#lista .dia-tit')).length === 3 && !(await sinBase.$('#lista .base-dia')), 'sin inducciones en la base de ingreso, los días salen sin comparar');
    await sinBase.close();
    cdu("CREATE TABLE IF NOT EXISTS personal_requisitos (clave VARCHAR(40) NOT NULL PRIMARY KEY, codigo VARCHAR(40) NOT NULL DEFAULT '', datos MEDIUMTEXT NOT NULL, huella CHAR(40) NOT NULL DEFAULT '', actualizado DATETIME NOT NULL, actualizado_por VARCHAR(150) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    const req = (clave, f) => `('${clave}', '${clave}', '{\\"k\\":[\\"in\\"],\\"in\\":{\\"f\\":\\"${f}\\",\\"c\\":\\"APROBADO\\"}}', '', NOW())`;
    cdu(`INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ${req('91001', AYER)}, ${req('91002', AYER)}, ${req('91003', hoy)}`);
    const pl = await pagina(b, PLANTA, 1200);
    await pl.goto(CDU + 'index.html');
    await pl.waitForSelector('#m-rep-induccion:not([hidden])');
    ok(/Reportes de inducción/.test(await texto(pl, '#m-rep-induccion')), 'el menú del administrador de la planta: «Reportes de inducción»');
    await pl.click('#m-rep-induccion');
    await pl.waitForSelector('#lista .rep');
    ok((await pl.$$('#lista .rep')).length === 4 && await texto(pl, '#r-reportes') === '4' && await texto(pl, '#r-personas') === '51' && await texto(pl, '#r-dias') === '3',
       'los 4 reportes de la semana: 51 personas (24 + 6 + 12 + 9) en 3 días');
    const r24 = '#lista .rep:has(.ta b:text-is("24"))';
    ok(/Reportó ING\. SOFIA RANGEL DE PRUEBA/.test(await texto(pl, r24)) && /montaje/.test(await texto(pl, r24)), 'cada uno con quién lo mandó y su nota');
    ok((await pl.$$(r24 + ' .hoja')).length === 3 && (await pl.$$(r24 + ' a.hoja[href*="tipo=ind_reporte"]')).length === 1, 'sus tres listas (el PDF se abre aparte)');
    const dias = await pl.$$eval('#lista .dia-tit', l => l.map(x => x.textContent));
    ok(dias.length === 3 && /· 12 personas/.test(dias[0]) && /· 30 personas/.test(dias[1]), 'por día, con la suma: ' + dias.join(' | '));
    const bases = await pl.$$eval('#lista .base-dia', l => l.map(x => x.textContent.replace(/\s+/g, ' ')));
    ok(bases.length === 3 && /En la base de ingreso: 1 persona con su inducción de ese día/.test(bases[0]) && /2 personas/.test(bases[1]) && /el cliente puede tardar/.test(bases[1]),
       'para comparar, la base de ingreso de cada día: ' + bases[1]);
    await pl.waitForFunction(() => [].every.call(document.querySelectorAll('#lista img'), i => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    ok(!(await pl.$('#lista [data-quitar]')), 'el administrador de la planta no los quita');
    await pl.click(r24 + ' [data-ver]');
    await pl.waitForFunction(() => { const i = document.getElementById('v-img'); return !document.getElementById('visor').hidden && i.complete && i.naturalWidth > 0; });
    ok(/Lista 1 de 3 · 24 personas/.test(await texto(pl, '#v-tx')), 'la lista en grande: ' + await texto(pl, '#v-tx'));
    await pl.click('#v-sig');
    await pl.waitForFunction(() => /Lista 3 de 3/.test(document.getElementById('v-tx').textContent));
    ok(true, '«›» pasa a la siguiente foto del reporte (la 3: el PDF se salta)');
    await pl.screenshot({ path: path.join(DIR, 'reportes_induccion_visor.png') });
    await pl.keyboard.press('Escape');
    ok(await pl.isHidden('#visor'), 'Esc la cierra');
    await pl.click('[data-rapido="1"]');
    await pl.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 3);
    ok(true, '«Hoy y ayer»: sus 3 reportes');
    await pl.click('[data-rapido="7"]');
    await pl.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 4);
    await pl.screenshot({ path: path.join(DIR, 'reportes_induccion_planta.png'), fullPage: true });
    const pl390 = await pagina(b, PLANTA, 390);
    await pl390.goto(CDU + 'reportes-induccion.html');
    await pl390.waitForSelector('#lista .rep');
    ok(await pl390.evaluate(() => document.documentElement.scrollWidth) <= 390, 'en un teléfono de 390 px nada se sale de lado');
    await pl390.screenshot({ path: path.join(DIR, 'reportes_induccion_telefono.png'), fullPage: true });
    const plIn = await pagina(b, PLANTA, 390);
    await plIn.goto(CDU + 'inducciones.html');
    await plIn.waitForURL(/reportes-induccion\.html$/, { timeout: 8000 });
    ok(true, 'el administrador de la planta que abre inducciones.html va a los reportes');

    // ═══ Administración AVBA: quita uno; su menú y su pantalla para mandar ═══
    const ad = await pagina(b, ADMIN, 1200);
    await ad.goto(CDU + 'reportes-induccion.html');
    await ad.waitForSelector('#lista [data-quitar]');
    await ad.click('#lista .rep:has(.ta b:text-is("12")) [data-quitar]');
    ok(/Se quitó el reporte/.test(await toast(ad, /Se quitó/)) && +reportes('WHERE cantidad = 12') === 0, 'Administración AVBA quita un reporte');
    await ad.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 3);
    await ad.goto(CDU + 'inducciones.html');
    await ad.waitForSelector('#c-rep');
    ok(await ad.isVisible('#b-menu'), 'Administración también abre la pantalla del encargado, con su flecha al menú');

    // ═══ Un día sin inducciones: 0 personas, sin evidencia (antier, que se quedó sin reporte) ═══
    await p.goto(CDU + 'inducciones.html');
    await p.waitForSelector('#f-rep:not([hidden])');
    await ponerFecha(p, ANTIER);
    await p.fill('#rep-cant', '0');
    await p.click('#rep-enviar');
    await recibido(p, /0 personas · sin evidencia/);
    ok(+reportes(`WHERE fecha = '${ANTIER}' AND cantidad = 0 AND esperados = 0`) === 1 && await p.evaluate(() => CA_REP_IND.pendientes()) === 0,
       'un día sin inducciones: con 0 personas no pide la foto y se manda («0 personas · sin evidencia», «✔ Recibido»)');
    await pl.reload();
    await pl.waitForFunction(() => document.querySelectorAll('#lista .rep').length === 4);
    const r0 = '#lista .rep:has(.ta b:text-is("0"))', t0 = await texto(pl, r0);
    ok(/Sin evidencia \(no hubo inducciones\)\./.test(t0) && /Reportó ING\. SOFIA RANGEL DE PRUEBA/.test(t0) && !(await pl.$(r0 + ' .hoja')) && !/Faltan/.test(t0), 'la planta lo ve con «Sin evidencia (no hubo inducciones)», sin fotos pendientes');
    ok(await texto(pl, '#r-reportes') === '4' && await texto(pl, '#r-personas') === '39' && await texto(pl, '#r-dias') === '3', 'cuenta como día reportado y no suma personas: 4 reportes, 39 personas (24 + 6 + 0 + 9) en 3 días');
    // Ese día la base de ingreso tampoco tiene a nadie: lo dice, sin el aviso de que el cliente puede tardar (ése sale donde no coinciden)
    const bd = await pl.$$eval('#lista .dia-tit', l => l.map(x => [x.textContent, x.nextElementSibling.textContent.replace(/\s+/g, ' ')]));
    ok(bd.length === 3 && /· 0 personas$/.test(bd[1][0]) && bd[1][1] === 'En la base de ingreso: 0 personas con su inducción de ese día.' && /2 personas .*el cliente puede tardar/.test(bd[0][1]), 'en la base de ingreso, nadie ese día: «' + bd[1][1] + '»');
    await (await pl.$(r0)).screenshot({ path: path.join(DIR, 'reportes_induccion_sin_personas.png') });

    // ═══ El guardia no lo ve; la vista previa ofrece el perfil ═══
    const g = await pagina(b, GUARDIA, 390);
    await g.goto(CDU + 'reportes-induccion.html');
    await g.waitForURL(/accesos\.html/, { timeout: 8000 }).catch(() => {});
    ok(/accesos\.html/.test(g.url()), 'el guardia que abre los reportes de inducción va a su caseta');
    const vp = await pagina(b, ADMIN, 1200);
    await vp.goto(CDU + 'perfiles.html');
    await vp.waitForSelector('text=Ver como el encargado de inducciones', { timeout: 8000 }).catch(() => {});
    ok(/Ver como el encargado de inducciones/.test(await texto(vp, 'body')), 'la vista previa de los perfiles ofrece «Ver como el encargado de inducciones»');
  } catch (e) { fallas++; console.log('FALLA', e.stack || e); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
