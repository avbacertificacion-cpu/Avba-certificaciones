// LA BASE DE PERSONAL POR EMPRESA en pantalla (LAL, cuidados 54 y 55): el menú del administrador de la planta, base-empresas.html (agregar empresas
// con su correo y a su gente, decir quién es apto, conectar la hoja de Google, mandar los QR), la pantalla sencilla del guardia y lo que hace la caseta: verde quien es apto; rojo «PERSONAL NO AUTORIZADO PARA ENTRAR», con el motivo, quien no lo es, a quien no han
// revisado y quien no está en la base; también sin internet. Contra la planta LAL (plantas.sh). Personas, empresas y correos inventados.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(150); } return false; };
const CAPTURAS = process.env.CAPTURAS || '';
const RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', LUCIA = 'LUCIA FERNANDA MOTA ARIZPE', BRUNO = 'BRUNO ALEJANDRO CANTU LERMA';
const NOMBRES = ['ADRIAN ACOSTA RUEDA', 'BEATRIZ BRAVO SOLIS', 'CARLOS CASAS MEZA', 'DANIELA DELGADO PUGA', 'ERNESTO ESPINO LARA', 'FABIOLA FRANCO ROJO', 'GERARDO GUERRA SALAS', 'HILDA HUERTA NIETO', 'IVAN IBARRA COTA'];
const base = [['Montajes Demo, S.A. de C.V.', 'obra@montajes-demo.com', [[RAMIRO, 'AREAS VERDES', 'SÍ', ''], [LUCIA, 'MANTENIMIENTO', 'NO', 'Falta su examen médico']]],
              ['TORTILLERIA LA MUESTRA', '', [[BRUNO, 'COCINA', '', '']]],
              ['CONSTRUCTORA EJEMPLO <b>', 'obra@constructora-demo.com', NOMBRES.map(n => [n, 'OBRA', 'SI', ''])],
              ['ABARROTES DE PRUEBA', 'compras@abarrotes-demo.com', [['JULIETA JASSO VELA', 'COMEDOR', 'SI', '']]]];
function excel(bloques, f) {
  const filas = [];
  for (const [e, c, g] of bloques) { filas.push(['EMPRESA', e, c, '', '']); for (const p of g) filas.push(['CONTRATISTA', ...p]); filas.push(['', '', '', '', '']); }
  execFileSync('php', ['-r', 'require "api/lib/xlsx.php"; $f = json_decode(stream_get_contents(STDIN), true); $x = new XlsxSimple(); $x->hoja("PERSONAL", ["TIPO", "EMPRESA / NOMBRE", "CORREO DE LA EMPRESA / ÁREA", "¿APTO?", "OBSERVACIONES / MOTIVO"], $f); $x->guardar($argv[1]);', f], { input: JSON.stringify(filas) });
  return f;
}
/** La cámara de la tableta, simulada */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(360, 1180, 330, 420, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b'; [314, 406].forEach(x => { g.beginPath(); g.arc(x, 410, 12, 0, Math.PI * 2); g.fill(); });
    const i = window.__cam.img;
    if (i) { const s = 280, cy = 930; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, cy - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, cy - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const panel = p => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden ? { clase: x.className.replace('lqr-panel ', '').replace('con-acc', '').trim(), texto: x.textContent.replace(/\s+/g, ' ') } : null; });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 14000 });
async function pasar(p, qr) {
  await sinPanel(p); await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRADA|NO AUTORIZADO/.test(x.textContent); }, null, { timeout: 12000 }); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const sesion = (u, rol, nombre) => ({ token: 'tok-' + u, usuario: u, rol, nombre });
async function pagina(b, s, { ancho = 420, alto = 900, url = 'base-empresas.html', antes = null } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: CAPTURAS ? 2 : 1 });
  await ctx.addInitScript(x => { if (x && !sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(x)); sessionStorage.setItem('ya', '1'); } }, s);
  if (antes) await ctx.addInitScript(antes);
  const p = await ctx.newPage(); p.errores = []; p.dialogos = []; p.acepta = true;
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => { p.dialogos.push(d.message()); p.acepta ? d.accept() : d.dismiss(); });
  await p.goto(LAL + url);
  return { ctx, p };
}
const foto = async (p, n) => { if (CAPTURAS) await p.screenshot({ path: `${CAPTURAS}/${n}.png`, fullPage: true }); };

(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs');
  const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
  execSync(`mysql -uroot -e "DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;"`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-prueba', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync('/tmp/ca-plantas/config', { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);
  const F1 = excel(base, `/tmp/ca-be-1-${process.pid}.xlsx`), F2 = excel([base[0]], `/tmp/ca-be-2-${process.pid}.xlsx`),
    F3 = excel([...base, ['ANDAMIOS CERRO ALTO DEMO', 'obra@cerroalto-demo.com', [['OMAR ALEJANDRO SIFUENTES CARRANZA', 'OBRA', 'SI', '']]]], `/tmp/ca-be-3-${process.pid}.xlsx`);
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    // ── El menú del administrador de la planta (cuidado 55) y la página vacía ──
    let { ctx, p } = await pagina(b, sesion('planta', 'PLANTA', 'ADMINISTRADOR DE PLANTA'), { url: 'index.html' });
    ok(await hasta(() => p.locator('#m-base-empresas').isVisible()), 'el administrador de la planta ve «Personal por empresa» en su menú');
    ok((await p.locator('main .mosaicos').first().locator('.mosaico:visible b').allInnerTexts()).join('|') === 'Contratistas y sus documentos|Entradas y salidas|Personal por empresa|Tablero|Mi contraseña', 'a la vista, sólo lo de todos los días: ' + (await p.locator('main .mosaicos').first().locator('.mosaico:visible b').allInnerTexts()).join(', '));
    await p.locator('#m-mas summary').click(); ok(await p.locator('#m-mas #m-personal').isVisible(), 'lo demás sigue en «Más opciones»');
    await p.locator('#m-personal').click();
    ok(await hasta(() => p.locator('#en-empresas a[href="base-empresas.html"]').isVisible()) && await p.locator('#en-empresas a[href="documental.html"]').isVisible() && !(await p.locator('#b-nueva:visible, #b-importar:visible, #c-drive:visible, #c-sp:visible').count()), 'en «Personal y permisos» no se agrega gente por otro lado ni se carga un Excel: manda a Control documental y a «Personal por empresa»');
    ok(await hasta(async () => /^Todavía no hay nadie\. Los contratistas llegan solos/.test(await p.locator('#lista').innerText())), 'y con la base vacía dice de dónde llega cada quien: «' + (await p.locator('#lista').innerText()) + '»');
    await p.goto(LAL + 'index.html'); await p.locator('#m-base-empresas').click();
    ok(await hasta(() => p.locator('#lista').getByText('Todavía no hay empresas').isVisible()) && /base-empresas/.test(p.url()), 'se abre y todavía no hay empresas');
    ok(await p.locator('#h-chip').textContent() === 'Hoja sin conectar' && !(await p.locator('#b-conectar').isVisible()), 'dice que la hoja no está conectada (conectarla es de Administración)');
    const emp = t => p.locator('.emp').filter({ hasText: t }), per = t => p.locator('.per').filter({ hasText: t }), toast = re => hasta(async () => re.test(await p.locator('#toast').textContent()));

    // ── Agregar una empresa con su correo ──
    await p.click('#b-empresa'); await p.fill('#ve-nombre', 'Grúas Ejemplo <b>'); await p.fill('#ve-correos', 'ventas-gruas'); await p.click('#v-empresa [type=submit]');
    ok(await hasta(() => p.locator('#v-empresa [data-err]').getByText('no es un correo válido').isVisible()), 'una empresa pide un correo de verdad, y lo dice ahí mismo');
    await p.fill('#ve-correos', 'ventas@gruas-demo.com'); await p.click('#v-empresa [type=submit]');
    ok(await hasta(async () => await p.locator('.emp').count() === 1 && await p.locator('#v-empresa').isHidden()) && /ventas@gruas-demo\.com/.test(await emp('Grúas Ejemplo <b>').innerText()), 'se agrega con su correo (un nombre con signos raros sale tal cual)');

    // ── Agregar a su gente y decir quién es apto ──
    await emp('Grúas').locator('[data-agregar]').click(); await p.fill('#vp-nombre', 'TOBIAS JAVIER QUEZADA RIOS'); await p.fill('#vp-area', 'OBRA');
    ok(await p.locator('#vp-sin').isVisible(), 'sin elegir si es apta, avisa que no va a poder entrar');
    await p.click('#vp-dec .si'); ok(await p.locator('#vp-sin').isHidden(), 'se elige con un toque'); await p.click('#v-persona [type=submit]');
    ok(await hasta(() => per('TOBIAS').isVisible()) && await per('TOBIAS').locator('.si').getAttribute('aria-pressed') === 'true' && /QR 20001 · la revisó ADMINISTRADOR DE PLANTA hoy/.test(await per('TOBIAS').innerText()), 'queda en su empresa, apta, con su QR y quién la aceptó');
    await per('TOBIAS').locator('.no').click(); ok(await p.locator('#vn-quien').textContent() === 'TOBIAS JAVIER QUEZADA RIOS', '«No apta» pregunta por qué');
    await p.fill('#vn-nota', 'Falta su examen médico'); await foto(p, 'base_no_apta'); await p.click('#v-no [type=submit]');
    ok(await hasta(async () => await per('TOBIAS').locator('.no').getAttribute('aria-pressed') === 'true') && /Falta su examen médico/.test(await per('TOBIAS').innerText()), 'y el motivo queda a la vista');
    await per('TOBIAS').locator('.si').click(); ok(await hasta(() => sql("SELECT apto, nota FROM base_personas WHERE codigo = '20001'") === 'SI'), 'un toque en «Apta» la acepta y borra el motivo');
    await hasta(async () => await per('TOBIAS').locator('.si').getAttribute('aria-pressed') === 'true');
    await per('TOBIAS').locator('[data-persona]').click(); await p.fill('#vp-nombre', 'ELSA MARINA OCHOA TREJO'); await p.click('#v-persona [type=submit]');
    ok(await hasta(() => p.locator('#v-persona [data-err]').getByText('Si es otra persona, agrégala como nueva').isVisible()), 'no se le puede poner el nombre de otra persona a su QR');
    await p.keyboard.press('Escape'); ok(await p.locator('#v-persona').isHidden(), 'se cierra con Escape');
    await per('TOBIAS').locator('[data-persona]').click(); await p.click('#vp-quitar');
    ok(await hasta(async () => await p.locator('.per').count() === 0) && /¿Quitar a TOBIAS/.test(p.dialogos.pop()), 'quitarla pregunta antes');
    await emp('Grúas').locator('[data-editar]').click(); await p.click('#ve-quitar'); ok(await hasta(async () => await p.locator('.emp').count() === 0), 'y una empresa sin gente se puede quitar');

    // ── Subir la hoja a mano (mientras no esté conectada) ──
    p.dialogos = []; await p.locator('#archivo').setInputFiles(F1);
    ok(await hasta(async () => await p.locator('.emp').count() === 4), 'se sube la hoja descargada y salen sus 4 empresas');
    ok((await p.locator('#cifras').innerText()).replace(/\s+/g, ' ').trim() === '13 personas de 4 empresas 1 sin revisar: no entran 11 aptas: entran 1 no apta ✎ 1 empresa sin correo Corregir', 'las cifras: ' + (await p.locator('#cifras').innerText()).replace(/\s+/g, ' '));
    ok(/obra@montajes-demo\.com/.test(await emp('Montajes').innerText()) && await emp('Montajes').locator('[data-enviar]').textContent() === 'Enviar sus 2 QR', 'cada empresa con su correo y su botón');
    ok(await emp('TORTILLERIA').locator('.falta').isVisible() && await emp('TORTILLERIA').getByText('Enviar sus QR').isDisabled(), 'a la que no tiene correo no se le puede mandar, y dice qué falta');
    await emp('Montajes').locator('summary').click();
    ok(await per('LUCIA').isVisible() && /MANTENIMIENTO · QR 200\d\d · desde la hoja/.test(await per('LUCIA').innerText()), 'al abrirla, su gente con su QR; dice que lo marcó la hoja');
    await foto(p, 'base_empresas_telefono');
    await p.click('[data-filtro="SR"]'); ok(await p.locator('.per').count() === 1 && await per('BRUNO').isVisible(), 'tocar «sin revisar» enseña sólo a quien falta por revisar');
    await per('BRUNO').locator('.si').click(); ok(await hasta(() => p.getByText('Ya se revisó a todos.').isVisible()), 'al aceptarla sale de la lista');
    await p.click('[data-filtro=""]'); sql("UPDATE base_personas SET apto = '', reviso = '' WHERE nombre LIKE 'BRUNO%'"); await p.reload(); await hasta(async () => await p.locator('.emp').count() === 4);
    await p.fill('#q', 'mota lucia'); ok(await p.locator('.emp').count() === 1 && await p.locator('.per').count() === 1, 'se busca por persona');
    await p.fill('#q', ''); ok(await p.locator('.emp').count() === 4, 'y al borrar regresan todas');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'en el teléfono nada se sale de la pantalla');

    // ── Corregir aquí lo que estaba por confirmar, sin ir a la hoja ──
    ok(!(await p.locator('[data-filtro="CO"]').count()) && /1 empresa sin correo/.test(await p.locator('[data-filtro="SC"]').innerText()), 'arriba dice qué falta corregir: una empresa sin correo');
    sql("UPDATE base_personas SET nota = 'Confirmar nombre: ¿ESTEVAN?', h_nota = 'Confirmar nombre: ¿ESTEVAN?' WHERE nombre LIKE 'RAMIRO%'"); sql("UPDATE base_personas SET nota = 'Confirmar nombre' WHERE nombre LIKE 'ADRIAN%'"); await p.reload();
    ok(await hasta(async () => /2 personas con datos por confirmar/.test(await p.locator('[data-filtro="CO"]').innerText())), 'y a quién hay que confirmarle algo'); await p.click('[data-filtro="CO"]');
    ok(await p.locator('.per').count() === 2 && await per('RAMIRO').locator('[data-corregir]').innerText() === 'Cambiar a RAMIRO ESTEVAN VILLARREAL DUARTE' && await per('ADRIAN').locator('.conf [data-persona]').innerText() === 'Corregir', 'las enseña juntas, con el nombre ya corregido cuando la nota lo dice');
    await foto(p, 'base_por_confirmar');
    await per('RAMIRO').locator('[data-corregir]').click(); ok(await hasta(async () => await p.locator('.per').count() === 1) && sql("SELECT CONCAT(nombre, '|', nota, '|', apto) FROM base_personas WHERE nombre LIKE 'RAMIRO%'") === 'RAMIRO ESTEVAN VILLARREAL DUARTE||SI', 'un toque lo corrige');
    await per('ADRIAN').locator('[data-bien]').click(); ok(await hasta(async () => !(await p.locator('[data-filtro="CO"]').count()) && await p.locator('.emp').count() === 4), '«Está bien así» quita el aviso; al terminar regresan todas');
    await p.click('[data-filtro="SC"]'); ok(await p.locator('.emp').count() === 1 && await emp('TORTILLERIA').getByText('Agregarlo').isVisible(), 'y a las empresas sin correo se les pone ahí mismo'); await p.click('[data-filtro="SC"]');
    sql(`UPDATE base_personas SET nombre = '${RAMIRO}' WHERE nombre LIKE 'RAMIRO%'`); sql(`UPDATE personal SET nombre = '${RAMIRO}' WHERE nombre LIKE 'RAMIRO%'`); await p.reload(); await hasta(async () => await p.locator('.emp').count() === 4);

    // ── Mandar los QR de una empresa ──
    p.dialogos = []; p.acepta = false; await emp('Montajes').locator('[data-enviar]').click(); await espera(300);
    ok(p.dialogos.pop() === '¿Enviar 2 QR de Montajes Demo, S.A. de C.V. a obra@montajes-demo.com?' && smtp.mensajes.length === 0, 'antes pregunta, con el correo a la vista; si dices que no, no manda nada');
    p.acepta = true; await emp('Montajes').locator('[data-enviar]').click();
    ok(await hasta(() => smtp.mensajes.length === 1) && smtp.mensajes[0].para.join() === 'obra@montajes-demo.com' && smtp.mensajes[0].adjuntos.length === 1, 'al aceptar, el PDF sale al correo de esa empresa');
    ok(await hasta(async () => /Se le enviaron 2 QR hoy a las \d\d:\d\d/.test(await emp('Montajes').innerText())) && await emp('Montajes').locator('[data-enviar]').textContent() === 'Enviar QR otra vez', 'y queda escrito cuándo');

    // ── Una hoja con menos de la mitad ──
    p.acepta = false; p.dialogos = []; await p.locator('#archivo').setInputFiles(F2);
    ok(await hasta(() => p.dialogos.length === 1) && /La hoja trae 2 personas y había 13/.test(p.dialogos[0]) && /¿Cargarla de todos modos\?/.test(p.dialogos[0]), 'una hoja con menos de la mitad pregunta antes');
    await espera(300); ok(sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '13', 'y si dices que no, no cambia nada');

    // ── Quien ya sube sus documentos (cuidado 61): el Excel no le da otro QR; si ya estaba aquí, se avisa con su botón para quitarla ──
    const [OMAR, HILDA, IVAN] = ['OMAR ALEJANDRO SIFUENTES CARRANZA', 'HILDA HUERTA NIETO', 'IVAN IBARRA COTA'];
    const doc = (action, payload) => fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' }, body: JSON.stringify({ action, payload }) }).then(r => r.json());
    await doc('DOC_EMPRESA_GUARDAR', { nombre: 'Andamios Cerro Alto Demo' });
    for (const n of [OMAR, HILDA, IVAN]) await doc('DOC_PERSONA_GUARDAR', { empresa_id: +sql('SELECT MAX(id) FROM doc_empresas'), nombre: n, puesto: 'ANDAMIERO' });
    p.acepta = true; p.dialogos = []; await p.locator('#archivo').setInputFiles(F3);
    ok(await hasta(async () => /OMAR ALEJANDRO SIFUENTES CARRANZA ya está en Control documental/.test(await p.locator('#h-avisos').innerText())) && await p.locator('.emp').count() === 4 && sql(`SELECT COUNT(*) FROM base_personas WHERE nombre = '${OMAR}'`) === '0', 'el contratista que viene en el Excel no se agrega, y el aviso queda a la vista');
    ok(/2 personas ya suben sus documentos y aquí tienen otro QR/.test(await p.locator('[data-filtro="DO"]').innerText()), 'a quien ya estaba se le señala arriba: ' + (await p.locator('[data-filtro="DO"]').innerText()).replace(/\s+/g, ' '));
    await p.click('[data-filtro="DO"]');
    ok(await p.locator('.per').count() === 2 && /Ya sube sus documentos en Andamios Cerro Alto Demo, con el QR LAL-0003/.test(await per('IVAN').locator('.conf').innerText()), 'las enseña juntas y dice con qué QR suben sus documentos: «' + (await per('IVAN').locator('.conf span').innerText()) + '»');
    await foto(p, 'base_dos_qr'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'sin salirse de la pantalla del teléfono');
    await per('IVAN').locator('[data-quitar]').click();
    ok(await hasta(async () => await p.locator('.per').count() === 1) && /¿Quitar a IVAN IBARRA COTA de esta lista\?/.test(p.dialogos[0]) && sql(`SELECT vigente FROM base_personas WHERE nombre = '${IVAN}'`) === '0', '«Quitar de aquí» pregunta y la quita: queda su otro QR');
    await per('HILDA').locator('[data-otra]').click();
    ok(await hasta(async () => !(await p.locator('[data-filtro="DO"]').count()) && await p.locator('.emp').count() === 4) && sql(`SELECT vigente FROM base_personas WHERE nombre = '${HILDA}'`) === '1', '«Es otra persona» la deja y quita el aviso');
    await p.reload(); await hasta(async () => await p.locator('.emp').count() === 4); ok(!(await p.locator('[data-filtro="DO"]').count()), 'y ya no se vuelve a preguntar');
    ok(p.errores.length === 0, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ── Conectar la hoja (Administración): el código que da la página corre en la hoja y la une ──
    ({ ctx, p } = await pagina(b, sesion('admin', 'ADMIN', 'ADMINISTRACION'), { ancho: 1280, alto: 900 }));
    ok(await hasta(() => p.locator('#b-conectar').isVisible()), 'Administración sí ve «Conectar la hoja»');
    await foto(p, 'base_empresas_computadora');
    await p.click('#b-conectar'); await p.click('#vc-generar'); await p.waitForSelector('#vc-2:not([hidden])');
    const codigo = await p.inputValue('#vc-codigo'); await foto(p, 'base_conectar');
    ok(/@OnlyCurrentDoc/.test(codigo) && !/DriveApp|GmailApp|openBy/.test(codigo) && codigo.includes(LAL + 'api/index.php'), 'el código sólo toca esa hoja y habla con esta planta');
    const { hojaFalsa } = await import('./hoja_falsa.mjs');
    const h = hojaFalsa({ codigo, filas: [['TIPO', 'EMPRESA / NOMBRE', 'CORREO DE LA EMPRESA / ÁREA', '¿APTO?', 'OBSERVACIONES / MOTIVO'],
      ...base.flatMap(([e, c, g]) => [['EMPRESA', e, c, '', ''], ...g.map(x => ['CONTRATISTA', ...x]), ['', '', '', '', '']])] });
    h.correr('instalar');
    ok(await hasta(() => p.locator('#v-conectar').isHidden(), 12000) && /quedó conectada/.test(await p.locator('#toast').textContent()) && await p.locator('#h-chip').textContent() === 'Hoja conectada', 'al ejecutarlo, la ventana se cierra sola: «La hoja quedó conectada»');
    ok(await p.locator('#b-subir').isHidden() && await p.locator('#b-hoja').isVisible(), 'ya no hace falta subir el Excel; la hoja se abre desde aquí');
    const E = p.locator('.emp').filter({ hasText: 'TORTILLERIA' }); await E.locator('[data-agregar]').click(); await p.fill('#vp-nombre', 'HILDA MARIA ROBLES SOTO'); await p.click('#vp-dec .si'); await p.click('#v-persona [type=submit]');
    ok(await hasta(async () => /1 cambio tuyo se escribe en la hoja/.test(await p.locator('#h-texto').textContent())), 'dice que su cambio va en camino a la hoja');
    h.correr(); ok(h.gente('TORTILLERIA LA MUESTRA').map(x => x[1] + ':' + x[3]).join() === BRUNO + ':,HILDA MARIA ROBLES SOTO:SÍ', 'y ahí queda, en su empresa');
    h.filas[h.buscar('TORTILLERIA LA MUESTRA')][2] = 'pedidos@tortilleria-demo.com'; h.correr(); await p.reload();
    ok(await hasta(async () => /pedidos@tortilleria-demo\.com/.test(await E.innerText())), 'lo que se escribe en la hoja se ve en la plataforma');
    ok(p.errores.length === 0, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : '')); await ctx.close();
    ({ ctx, p } = await pagina(b, sesion('punto1', 'ACCESOS', 'CASETA PUNTO 1')));
    ok(await hasta(() => p.locator('#sin-permiso').isVisible()) && !(await p.locator('#todo').isVisible()), 'el guardia no la ve'); await ctx.close();
    ({ ctx, p } = await pagina(b, null));
    ok(await hasta(() => /login\.html\?volver=base-empresas\.html/.test(p.url())), 'sin sesión, pide iniciarla y regresa aquí');
    await p.fill('#usuario', 'planta'); await p.fill('#password', 'prueba-local'); await p.keyboard.press('Enter');
    ok(await hasta(() => /base-empresas\.html$/.test(p.url())), 'al iniciar sesión abre esta página'); await ctx.close();

    // ── La caseta ──
    const id = n => sql(`SELECT codigo FROM base_personas WHERE nombre = '${n}'`);
    const ID = { ok: id(RAMIRO), no: id(LUCIA), vacio: id(BRUNO), fuera: '20777' };
    sql("UPDATE usuarios SET modo = NULL WHERE usuario = 'punto1'");
    ({ ctx, p } = await pagina(b, sesion('punto1', 'ACCESOS', 'CASETA PUNTO 1'), { ancho: 800, alto: 1280, url: 'accesos.html', antes: camara }));
    await p.waitForSelector('.guardia-sencillo #btn-carril-auto', { timeout: 10000 });
    const ve = async s => (await p.locator(s).count()) > 0 && await p.locator(s).first().isVisible();
    ok(/Con el QR de cada persona\s+INICIAR ESCANEO/.test(await p.locator('#btn-carril-auto').innerText()) && await ve('.cap.inc') && await ve('.cap.obs') && await ve('#buscar-q') && await ve('#tarjeta-lista'), 'el guardia (cuidado 55): INICIAR ESCANEO, INCIDENCIA, OBSERVACIÓN, buscar y sus entradas y salidas');
    const sobra = []; for (const s of ['.cap.ent', '.cap.sal', '.cap.tmpe', '.cap.tmps', '#btn-validar', '#btn-carril-ent', '#btn-carril-sal', '#fijo-modo']) if (await ve(s)) sobra.push(s);
    ok(!sobra.length, 'y nada más' + (sobra.length ? ': sobra ' + sobra.join(', ') : '')); await foto(p, 'guardia_sencillo');
    await p.click('#btn-carril-auto'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    const camaraDice = (await p.locator('#lqr').innerText()).replace(/\s+/g, ' ');
    ok(/Acerca el QR de tu credencial/.test(camaraDice) && !/INE|licencia|pasaporte/i.test(camaraDice), 'la cámara pide sólo el QR: «' + camaraDice.slice(0, 120) + '»');
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total >= 13; } catch (e) { return false; } }, null, { timeout: 12000 });
    const n = c => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo = '${c}'`);
    const casos = [[ID.ok, 'verde', /ENTRADA REGISTRADA[\s\S]*RAMIRO/, 'apta', '1'], [ID.no, 'rojo', /NO AUTORIZADO PARA ENTRAR[\s\S]*NO APTO · FALTA SU EXAMEN MÉDICO/, 'no apta', '0'],
      [ID.vacio, 'rojo', /NO AUTORIZADO PARA ENTRAR[\s\S]*TODAVÍA NO LA REVISA/, 'sin revisar', '0'], [ID.fuera, 'rojo', /NO AUTORIZADO PARA ENTRAR[\s\S]*NO ESTÁ EN LA BASE DE PERSONAL DE LA PLANTA/, 'fuera de la base', '0']];
    for (const [c, color, re, dice, veces] of casos) {
      const x = await pasar(p, c);
      ok(x.clase === color && re.test(x.texto), `${dice}: ${color} · «${x.texto.slice(0, 150)}»`);
      if (dice === 'no apta' || dice === 'fuera de la base') await foto(p, 'base_caseta_' + dice.replace(/ /g, '_'));
      await espera(600); ok(n(c) === veces, veces === '1' ? '…y se registra su entrada' : '…y su entrada no se registra');
    }
    ok(await hasta(() => +sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo = 'DENEGADO'") >= 3), 'los intentos quedan en las incidencias');

    // ── Sin internet, con la copia del equipo ──
    await sinPanel(p); await espera(6600); await ctx.setOffline(true);
    let x = await pasar(p, ID.no); ok(x.clase === 'rojo' && /NO APTO/.test(x.texto), 'sin internet, la no apta tampoco entra');
    x = await pasar(p, '20778'); ok(x.clase === 'rojo' && /NO ESTÁ EN LA BASE/.test(x.texto), 'ni quien no está en la base');
    x = await pasar(p, id(NOMBRES[0])); ok(x.clase === 'verde', 'y la apta sí');
    await ctx.setOffline(false);
    ok(p.errores.length === 0, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
  } finally { await b.close(); await smtp.cerrar(); for (const f of [F1, F2, F3, CONFIG_GESTION]) try { fs.unlinkSync(f); } catch (e) {} }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA', e); process.exit(1); });
