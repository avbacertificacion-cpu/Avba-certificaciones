// LA BASE DE PERSONAL POR EMPRESA en pantalla (TMZ, cuidado 54): base-empresas.html (subir la hoja, ver a cada empresa con su gente y mandarle sus
// QR a su correo) y lo que hace la caseta con ella: verde quien es apto; rojo «ACCESO NEGADO», con el motivo, quien no lo es, a quien no han
// revisado y quien no está en la base; también sin internet. Contra la planta TMZ (plantas.sh). Personas, empresas y correos inventados.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const TMZ = 'http://localhost:8796/controlaccesos-tmz/';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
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
  try { await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRAD|NEGADO|ADENTRO/.test(x.textContent); }, null, { timeout: 12000 }); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const sesion = (u, rol, nombre) => ({ token: 'tok-' + u, usuario: u, rol, nombre });
async function pagina(b, s, { ancho = 420, alto = 900, url = 'base-empresas.html', antes = null } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: CAPTURAS ? 2 : 1 });
  await ctx.addInitScript(x => { if (x && !sessionStorage.getItem('ya')) { localStorage.setItem('ca_tmz_sesion', JSON.stringify(x)); sessionStorage.setItem('ya', '1'); } }, s);
  if (antes) await ctx.addInitScript(antes);
  const p = await ctx.newPage(); p.errores = []; p.dialogos = []; p.acepta = true;
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => { p.dialogos.push(d.message()); p.acepta ? d.accept() : d.dismiss(); });
  await p.goto(TMZ + url);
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
  const F1 = excel(base, `/tmp/ca-be-1-${process.pid}.xlsx`), F2 = excel([base[0]], `/tmp/ca-be-2-${process.pid}.xlsx`);
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    // ── El menú y la página vacía ──
    let { ctx, p } = await pagina(b, sesion('planta', 'PLANTA', 'ADMINISTRADOR DE PLANTA'), { url: 'index.html' });
    ok(await hasta(() => p.locator('#m-base-empresas').isVisible()), 'el administrador de la planta ve «Personal por empresa» en su menú');
    await p.locator('#m-base-empresas').click();
    ok(await hasta(() => p.locator('#lista').getByText('Todavía no hay nadie').isVisible()) && /base-empresas/.test(p.url()), 'se abre y todavía no hay nadie');
    ok(await p.locator('#h-chip').textContent() === 'Sin conectar' && !(await p.locator('#b-conectar').isVisible()), 'dice que la hoja no está conectada (conectarla es de Administración)');

    // ── Subir la hoja ──
    await p.locator('#archivo').setInputFiles(F1);
    ok(await hasta(async () => await p.locator('.emp').count() === 4), 'se sube la hoja descargada y salen sus 4 empresas');
    ok(/13 personas de 4 empresas · aptas: 11/.test(await p.locator('#toast').textContent()), 'dice cómo quedó: «' + (await p.locator('#toast').textContent()) + '»');
    ok((await p.locator('#cifras').innerText()).replace(/\s+/g, ' ').trim() === '13 personas de 4 empresas 11 aptas: entran 1 no aptas 1 sin revisar: no entran', 'las cifras');
    const emp = t => p.locator('.emp').filter({ hasText: t });
    ok(/obra@montajes-demo\.com/.test(await emp('Montajes').innerText()) && await emp('Montajes').locator('[data-enviar]').textContent() === 'Enviar sus 2 QR', 'cada empresa con su correo y su botón');
    ok(await emp('TORTILLERIA').locator('.falta').isVisible() && await emp('TORTILLERIA').locator('button').isDisabled(), 'a la que no tiene correo no se le puede mandar, y dice qué falta');
    ok(await p.locator('.emp b').filter({ hasText: 'CONSTRUCTORA EJEMPLO <b>' }).count() === 1, 'un nombre con signos raros sale tal cual');
    await emp('Montajes').locator('summary').click();
    ok(/LUCIA FERNANDA MOTA ARIZPE\s+Falta su examen médico\s+3000\d\s+No apta/.test(await emp('Montajes').innerText()), 'al abrirla, su gente con su QR y por qué no es apta');
    await foto(p, 'base_empresas_telefono');
    await p.fill('#q', 'mota lucia');
    ok(await p.locator('.emp').count() === 1 && await p.locator('.per').count() === 1, 'se busca por persona');
    await p.fill('#q', ''); ok(await p.locator('.emp').count() === 4, 'y al borrar regresan todas');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'en el teléfono nada se sale de la pantalla');

    // ── Mandar los QR de una empresa ──
    p.acepta = false; await emp('Montajes').locator('[data-enviar]').click(); await espera(300);
    ok(p.dialogos.pop() === '¿Enviar 2 QR de Montajes Demo, S.A. de C.V. a obra@montajes-demo.com?' && smtp.mensajes.length === 0, 'antes pregunta, con el correo a la vista; si dices que no, no manda nada');
    p.acepta = true; await emp('Montajes').locator('[data-enviar]').click();
    ok(await hasta(() => smtp.mensajes.length === 1) && smtp.mensajes[0].para.join() === 'obra@montajes-demo.com' && smtp.mensajes[0].adjuntos.length === 1, 'al aceptar, el PDF sale al correo de esa empresa');
    ok(await hasta(async () => /Se le enviaron 2 QR hoy a las \d\d:\d\d/.test(await emp('Montajes').innerText())) && await emp('Montajes').locator('[data-enviar]').textContent() === 'Enviar todos otra vez', 'y queda escrito cuándo');
    ok(await emp('Montajes').locator('details').evaluate(d => d.open), 'la que estaba abierta sigue abierta');

    // ── Una hoja con menos de la mitad ──
    p.acepta = false; p.dialogos = []; await p.locator('#archivo').setInputFiles(F2);
    ok(await hasta(() => p.dialogos.length === 1) && /La hoja trae 2 personas y había 13/.test(p.dialogos[0]) && /¿Cargarla de todos modos\?/.test(p.dialogos[0]), 'una hoja con menos de la mitad pregunta antes');
    await espera(300); ok(sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '13', 'y si dices que no, no cambia nada');
    ok(p.errores.length === 0, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
    ({ ctx, p } = await pagina(b, sesion('admin', 'ADMIN', 'ADMINISTRACION'), { ancho: 1280, alto: 900 }));
    ok(await hasta(() => p.locator('#b-conectar').isVisible()), 'Administración sí ve «Conectar la hoja de Google»');
    await foto(p, 'base_empresas_computadora'); await ctx.close();
    ({ ctx, p } = await pagina(b, sesion('punto1', 'ACCESOS', 'CASETA PUNTO 1')));
    ok(await hasta(() => p.locator('#sin-permiso').isVisible()) && !(await p.locator('#todo').isVisible()), 'el guardia no la ve'); await ctx.close();
    ({ ctx, p } = await pagina(b, null));
    ok(await hasta(() => /login\.html\?volver=base-empresas\.html/.test(p.url())), 'sin sesión, pide iniciarla y regresa aquí');
    await p.fill('#usuario', 'planta'); await p.fill('#password', 'prueba-local'); await p.keyboard.press('Enter');
    ok(await hasta(() => /base-empresas\.html$/.test(p.url())), 'al iniciar sesión abre esta página'); await ctx.close();

    // ── La caseta ──
    const id = n => sql(`SELECT codigo FROM base_personas WHERE nombre = '${n}'`);
    const ID = { ok: id(RAMIRO), no: id(LUCIA), vacio: id(BRUNO), fuera: '30777' };
    sql("UPDATE usuarios SET modo = NULL WHERE usuario = 'punto1'");
    ({ ctx, p } = await pagina(b, sesion('punto1', 'ACCESOS', 'CASETA PUNTO 1'), { ancho: 800, alto: 1280, url: 'accesos.html', antes: camara }));
    await p.waitForSelector('#btn-carril-auto:not([hidden])', { timeout: 10000 });
    await p.click('#btn-carril-auto'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total >= 13; } catch (e) { return false; } }, null, { timeout: 12000 });
    const n = c => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo = '${c}'`);
    const casos = [[ID.ok, 'verde', /ENTRADA REGISTRADA[\s\S]*RAMIRO/, 'apta', '1'], [ID.no, 'rojo', /ACCESO NEGADO[\s\S]*NO APTO · FALTA SU EXAMEN MÉDICO/, 'no apta', '0'],
      [ID.vacio, 'rojo', /ACCESO NEGADO[\s\S]*TODAVÍA NO LA REVISA/, 'sin revisar', '0'], [ID.fuera, 'rojo', /ACCESO NEGADO[\s\S]*NO ESTÁ EN LA BASE DE PERSONAL DE LA PLANTA/, 'fuera de la base', '0']];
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
    x = await pasar(p, '30778'); ok(x.clase === 'rojo' && /NO ESTÁ EN LA BASE/.test(x.texto), 'ni quien no está en la base');
    x = await pasar(p, id(NOMBRES[0])); ok(x.clase === 'verde', 'y la apta sí');
    await ctx.setOffline(false);
    ok(p.errores.length === 0, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
  } finally { await b.close(); await smtp.cerrar(); for (const f of [F1, F2, CONFIG_GESTION]) try { fs.unlinkSync(f); } catch (e) {} }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA', e); process.exit(1); });
