// TMZ: entrar enseñando la INE (por atrás), la licencia o el pasaporte; el QR queda de respaldo (regla tarjeta.documentoOficial; cuidado 53).
// Pedido del usuario: «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí pasaporte, con eso
// evitamos generar qr».
//  1) La primera vez, sin ligar nada: la INE reconoce a la persona por su nombre, registra su entrada y queda ligada; después, su salida.
//  2) Su pasaporte también. 3) Los QR del reverso no estorban. 4) A quien no puede entrar, en rojo. 5) Quien no está en la base: amarillo.
//  6) Un nombre parecido: el guardia lo confirma y entra. 7) La licencia (su código): se liga una vez. 8) Otra tableta ya lo sabe.
//  9) Sin internet. 10) Con los botones, «VALIDAR PERSONA» y «Buscar persona» («Con qué entra», ligar y quitar). 11) El QR sigue sirviendo.
//  12) Ni el número ni los datos del documento quedan en la tableta o en el servidor. 13) CDU no lee documentos.
// Con las TRES plantas (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh); la cámara se simula. Personas y documentos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const M = require('../documentos_muestra.js');
const B = 'http://localhost:8796/';
const TMZ = B + 'controlaccesos-tmz/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (planta, accion, tok, payload = {}) => (await fetch(planta + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const regs = codigo => sql(`SELECT GROUP_CONCAT(UPPER(LEFT(tipo, 1)) ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${codigo}'`).replace('NULL', '');
const CAP = process.env.CA_CAPTURAS;

/** La cámara: una persona con el documento en las manos, un poco chueco y con el grano de una cámara */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1080; lienzo.height = 1920;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, ancho: 0 };
  const grano = document.createElement('canvas'); grano.width = grano.height = 256;
  { const q = grano.getContext('2d'), d = q.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 18; } q.putImageData(d, 0, 0); }
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(540, 1770, 495, 630, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(540, 600, 190, 240, 0, 0, Math.PI * 2); g.fill();
    const i = window.__cam.img, w = window.__cam.ancho;
    if (i) { const h = w * i.naturalHeight / i.naturalWidth; g.save(); g.translate(540 + Math.random() * 3, window.__cam.cy); g.rotate(0.02 + Math.random() * 0.004); g.drawImage(i, -w / 2, -h / 2, w, h); g.restore(); }
    g.fillStyle = g.createPattern(grano, 'repeat'); g.save(); g.translate(Math.random() * 200 | 0, Math.random() * 200 | 0); g.fillRect(-200, -200, 1480, 2320); g.restore();
    setTimeout(pinta, 60);
  })();
  window.__ver = (url, ancho, cy) => new Promise(si => {
    if (!url) { window.__cam.img = null; si(); return; }
    const i = new Image(); i.onload = () => { window.__cam = { img: i, ancho, cy: cy || 1330 }; si(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function tableta(b, planta, pref, sesion, { ancho = 800, alto = 1280, min = 0.03 } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas && j.reglas.entradaSalidaMin) j.reglas.entradaSalidaMin = min; await rt.fulfill({ response: resp, json: j }); } catch (e) { rt.abort().catch(() => {}); }
  });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } window.CA_FIJO_VUELVE_MS = 3000; window.CA_QR_FOTO_CUENTA_S = 1; }, [pref + 'sesion', sesion]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.dialogos = []; p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(); });
  p.envios = []; p.on('request', r => { if (r.method() === 'POST') p.envios.push(r.postData() || ''); else p.envios.push(r.url()); });
  await p.goto(planta + 'accesos.html');
  await p.waitForFunction(() => { try { return !!JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'); } catch (e) { return false; } }, null, { timeout: 10000 });
  return { ctx, p };
}
const lista = p => p.waitForFunction(() => window.CA_LECTOR_QR.disponible().then(d => d.documento), null, { timeout: 20000 });
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const panel = p => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden ? null : { clase: x.className.replace('lqr-panel ', '').replace('con-acc', '').trim(), texto: x.textContent.replace(/\s+/g, ' ') }; });
const esperaPanel = (p, re, ms = 15000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 14000 });
const ANCHO = { ine: 560, pasaporte: 700, licencia: 480 };
async function pasar(p, url, ancho, re = 'REGISTRAD|NEGADO|GUARDIA') {
  await sinPanel(p);
  const t = Date.now();
  await p.evaluate(([u, a]) => window.__ver(u, a), [url, ancho]);
  try { await esperaPanel(p, re); } catch (e) { console.log('   (en la cámara: «' + await txt(p, '#lqr .lqr-estado').catch(() => '') + '»)'); if (CAP) await p.screenshot({ path: CAP + '/doc_falla.png' }); throw e; } finally { await p.evaluate(() => window.__ver(null)); }
  return Object.assign(await panel(p), { ms: Date.now() - t });
}
const buscar = async (p, id) => { await p.fill('#buscar-q', id); await p.click('#buscar-form button[type=submit]'); await p.waitForSelector('#v-persona:not([hidden])'); await p.waitForFunction(() => /días/.test(document.getElementById('per-resumen').textContent), null, { timeout: 8000 }); };

(async () => {
  const b = await chromium.launch();
  try {
    const alta = async nombre => { const r = await post(TMZ, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' }); if (r.status !== 'success') ok(false, JSON.stringify(r)); return sql(`SELECT codigo FROM personal WHERE nombre='${nombre.toUpperCase()}' ORDER BY id DESC LIMIT 1`); };
    const P1 = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE'), P2 = await alta('LUCIA OCHOA MIRELES'), P3 = await alta('PEDRO VEGA CRUZ'), P4 = await alta('NORMA ISELA TREVIÑO GARZA');
    await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
    await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios de Prueba' });
    const doc = await post(TMZ, 'DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: +sql('SELECT MAX(id) FROM doc_empresas'), nombre: 'Julián Mercado Sifuentes', puesto: 'Andamiero' });
    ok([P1, P2, P3, P4].every(Boolean) && doc.persona && doc.persona.carnet === 'TMZ-0001', 'cuatro personas en la base y una del control documental sin sus documentos');
    const INE = {
      ramiro: { apellidos: 'VILLARREAL DUARTE', nombres: 'RAMIRO ESTEBAN', nac: '870315', cic: '204816357' },
      lucia: { apellidos: 'OCHOA MIRELES', nombres: 'LUCIA FERNANDA', nac: '910720', cic: '731950248', sexo: 'M' },
      norma: { apellidos: 'TREVIÑO GARZA', nombres: 'NORMA ISELA', nac: '850101', cic: '518273640', sexo: 'M' },
      julian: { apellidos: 'MERCADO SIFUENTES', nombres: 'JULIAN', nac: '900101', cic: '907152634' },
      nadie: { apellidos: 'ZAMUDIO PALOMO', nombres: 'HORACIO', nac: '790909', cic: '360482715' } };
    const LIC = svgQR('https://licencias.ejemplo.mx/validar?folio=SLP00418273');
    const S1 = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', modo: '', llave_envio: llave('punto1') };
    const S2 = { token: 'tok-punto2', rol: 'ACCESOS', usuario: 'punto2', nombre: 'CASETA PUNTO 2', turno: 'N', modo: '', llave_envio: llave('punto2') };

    const T = await tableta(b, TMZ, 'ca_tmz_', S1), p = T.p;
    await lista(p);
    ok(true, 'el lector de documentos se prepara al abrir la caseta (así después sirve sin señal)');
    await p.waitForFunction(() => { const d = JSON.parse(localStorage.getItem('ca_accesos_docof') || 'null'); return d && d.sal; }, null, { timeout: 8000 });
    await p.click('#btn-carril-auto');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.waitForFunction(() => /INE por atrás/.test(document.querySelector('#lqr .lqr-sub').textContent) && /lee INE/.test(document.querySelector('#lqr .lqr-motor').textContent), null, { timeout: 8000 });
    ok(/licencia/.test(await txt(p, '#lqr .lqr-sub')) && /QR/.test(await txt(p, '#lqr .lqr-sub')), 'la cámara dice qué enseñar: ' + await txt(p, '#lqr .lqr-sub'));

    // ══ 1) La INE ══
    if (CAP) { await p.evaluate(([u, a]) => window.__ver(u, a), [M.ine(INE.nadie), 100]); await espera(700); await p.evaluate(() => window.__ver(null)); }
    let r = await pasar(p, M.ine(INE.ramiro), ANCHO.ine);
    if (CAP) await p.screenshot({ path: CAP + '/doc_entrada.png' });
    ok(r.clase === 'verde' && /ENTRADA REGISTRADA/.test(r.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(r.texto), 'la primera vez, sólo con enseñar su INE: ENTRADA (' + r.ms + ' ms)');
    ok(await hasta(() => regs(P1) === 'E' && sql(`SELECT CONCAT(codigo, '|', tipo, '|', via) FROM personal_documentos WHERE vigente=1`) === P1 + '|INE|nombre'), 'queda registrada y su INE ligada sola');
    ok(/Con su INE/i.test(sql(`SELECT nota FROM accesos_registros WHERE codigo='${P1}'`)), 'el registro dice «Con su INE»');
    await espera(6300);
    r = await pasar(p, M.ine(INE.ramiro), ANCHO.ine);
    ok(r.clase === 'azul' && /SALIDA REGISTRADA/.test(r.texto) && await hasta(() => regs(P1) === 'E,S'), 'la vuelve a enseñar: su SALIDA');
    // ══ 2) Pasaporte ══
    r = await pasar(p, M.pasaporte({ ...INE.ramiro, numero: 'G30481726' }), ANCHO.pasaporte);
    ok(/ENTRADA REGISTRADA/.test(r.texto) && /RAMIRO/.test(r.texto) && await hasta(() => sql(`SELECT COUNT(*) FROM personal_documentos WHERE codigo='${P1}' AND vigente=1`) === '2'), 'con su pasaporte también es él (' + r.ms + ' ms)');
    // ══ 3) Un QR del reverso que sí se lee ══
    r = await pasar(p, M.ine(INE.norma, { qr: svgQR('https://qr.ine.mx/') }), ANCHO.ine);
    ok(/ENTRADA REGISTRADA/.test(r.texto) && /NORMA ISELA TREVIÑO GARZA/.test(r.texto), 'los QR del reverso no estorban: se leen sus renglones (con ñ)');
    // ══ 4) Rojo ══
    r = await pasar(p, M.ine(INE.julian), ANCHO.ine);
    ok(r.clase === 'rojo' && /ACCESO NEGADO/.test(r.texto) && /JULIAN MERCADO/.test(r.texto) && regs('0001') === '' && regs('TMZ-0001') === '', 'a quien le faltan documentos: rojo, no se registra');
    // ══ 5) Nadie ══
    r = await pasar(p, M.ine(INE.nadie), ANCHO.ine);
    ok(r.clase === 'amarillo' && /PASA CON EL GUARDIA/.test(r.texto) && /HORACIO ZAMUDIO PALOMO/.test(r.texto) && /Nadie en la base/.test(r.texto) && sql("SELECT COUNT(*) FROM personal_documentos WHERE tipo='INE'") === '3', 'quien no está en la base: amarillo, no se registra ni se liga');
    // ══ 6) Parecido ══
    await sinPanel(p);
    r = await pasar(p, M.ine(INE.lucia), ANCHO.ine);
    ok(r.clase === 'amarillo' && /nombre parecido/.test(r.texto) && regs(P2) === '', 'la base la tiene sin su segundo nombre: no se adivina');
    await p.click('#lqr [data-accion=ligar]');
    await p.waitForSelector('#v-doc:not([hidden])');
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(await txt(p, '#doc-leido')) && (await p.$$('#doc-lista [data-doc-persona]')).length === 1 && await p.isHidden('#lqr'), 'el guardia la ve propuesta');
    if (CAP) await p.screenshot({ path: CAP + '/doc_dequien.png' });
    await p.click('#doc-lista [data-doc-persona]');
    ok(/LUCIA OCHOA MIRELES/.test(await txt(p, '#doc-elegida-in')) && await p.isHidden('#doc-tipo-c'), 'y confirma viéndola: ' + await txt(p, '#doc-pregunta'));
    if (CAP) await p.screenshot({ path: CAP + '/doc_confirmar.png' });
    await p.click('#doc-si');
    ok(await hasta(() => regs(P2) === 'E' && sql(`SELECT via FROM personal_documentos WHERE codigo='${P2}' AND vigente=1`) === 'guardia'), 'queda ligada y sigue con su entrada');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 30000 });
    ok(true, 'la cámara vuelve sola');
    await espera(2500);
    r = await pasar(p, M.ine(INE.lucia), ANCHO.ine);
    ok(/SALIDA REGISTRADA/.test(r.texto) && /LUCIA/.test(r.texto), 'la siguiente vez ya la conoce');
    // ══ 7) La licencia ══
    r = await pasar(p, M.licencia(LIC), ANCHO.licencia);
    ok(r.clase === 'amarillo' && /primera vez que se lee/.test(r.texto) && regs(P3) === '', 'una licencia que no conoce: amarillo');
    await p.click('#lqr [data-accion=ligar]');
    await p.waitForSelector('#v-doc:not([hidden])');
    await p.fill('#doc-q', 'pedro vega');
    await p.click('#doc-lista [data-doc-persona]', { timeout: 6000 });
    ok(await p.isVisible('#doc-tipo') && await p.inputValue('#doc-tipo') === 'LICENCIA', 'se busca por su nombre; «Licencia de conducir» ya elegida');
    await p.click('#doc-si');
    ok(await hasta(() => regs(P3) === 'E' && sql(`SELECT tipo FROM personal_documentos WHERE codigo='${P3}' AND vigente=1`) === 'LICENCIA'), 'ligada, y su entrada registrada');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 30000 });
    // ══ 11) Su QR ══
    r = await pasar(p, svgQR(P4), 380);
    ok(/SALIDA REGISTRADA/.test(r.texto) && /NORMA/.test(r.texto), 'el QR sigue sirviendo, de respaldo');
    ok(!p.errores.length, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));

    // ══ 12) Privacidad ══
    const guardado = await p.evaluate(async () => {
      let t = JSON.stringify(localStorage) + JSON.stringify(sessionStorage);
      for (const d of await indexedDB.databases()) await new Promise(si => { const q = indexedDB.open(d.name); q.onsuccess = () => { const db = q.result, n = [...db.objectStoreNames]; if (!n.length) return si(); const tx = db.transaction(n); n.forEach(s => { const g = tx.objectStore(s).getAll(); g.onsuccess = () => { t += JSON.stringify(g.result); }; }); tx.oncomplete = si; }; });
      return t;
    });
    const secretos = [...Object.values(INE).map(x => x.cic), 'G30481726', 'SLP00418273', '870315', 'HORACIO', 'LUCIA FERNANDA'];
    const enBase = execSync('mysqldump -uprueba -pprueba -h127.0.0.1 --skip-extended-insert ca_prueba_tmz').toString();
    ok(!secretos.some(s => guardado.includes(s)), 'en la tableta no queda ningún número ni dato del documento' + secretos.filter(s => guardado.includes(s)).join());
    ok(!secretos.some(s => enBase.includes(s)) && !secretos.some(s => p.envios.join('\n').includes(s)), 'ni se manda ni queda en el servidor');
    await T.ctx.close();

    // ══ 8) Otra tableta (y con los botones) ══
    const T2 = await tableta(b, TMZ, 'ca_tmz_', S2, { ancho: 390, alto: 800 }), q = T2.p;
    await lista(q);
    await q.waitForFunction(() => { const d = JSON.parse(localStorage.getItem('ca_accesos_docof') || 'null'); return d && Object.keys(d.ligas).length >= 5; }, null, { timeout: 8000 });
    const conBoton = async (sel, url, ancho) => { await q.click(sel); await q.waitForSelector('#lqr:not([hidden])'); await q.evaluate(([u, a]) => window.__ver(u, a, 1150), [url, ancho]); await q.waitForSelector('#lqr', { state: 'hidden', timeout: 15000 }); await q.evaluate(() => window.__ver(null)); };
    await conBoton('.cap.sal', M.licencia(LIC), ANCHO.licencia);
    ok(await hasta(() => regs(P3) === 'E,S'), 'otra tableta, con el botón SALIDA: la licencia ya la conoce');
    await q.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });
    // Validar: no registra
    const antes = sql('SELECT COUNT(*) FROM accesos_registros');
    await conBoton('#btn-validar', M.ine(INE.ramiro), ANCHO.ine);
    await q.waitForSelector('#v-persona:not([hidden])');
    ok(/RAMIRO ESTEBAN/.test(await txt(q, '#per-nombre')) && sql('SELECT COUNT(*) FROM accesos_registros') === antes, '«VALIDAR PERSONA» con la INE: dice quién es y no registra nada');
    await q.waitForSelector('#per-doc li');
    ok((await q.$$('#per-doc li')).length === 2 && /INE/.test(await txt(q, '#per-doc')) && /Pasaporte/.test(await txt(q, '#per-doc')), '«Con qué entra»: ' + await txt(q, '#per-doc ul'));
    if (CAP) { await q.locator('#per-doc').scrollIntoViewIfNeeded(); await q.screenshot({ path: CAP + '/doc_persona_390.png' }); }
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'en un teléfono nada se sale de lado');
    await q.click('#per-doc li:last-child [data-quitar-doc]');
    ok(await hasta(() => sql(`SELECT COUNT(*) FROM personal_documentos WHERE codigo='${P1}' AND vigente=1`) === '1') && q.dialogos.some(d => /Quitarle a RAMIRO/.test(d)), 'quitarle uno (pregunta antes)');
    await q.waitForFunction(() => document.querySelectorAll('#per-doc li').length === 1);
    // Lo que quitó el guardia no vuelve solo por el nombre: se le pregunta
    await q.click('#per-cerrar');
    await conBoton('.cap.ent', M.pasaporte({ ...INE.ramiro, numero: 'G30481726' }), ANCHO.pasaporte);
    await q.waitForSelector('#v-doc:not([hidden])', { timeout: 6000 });
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(q, '#doc-lista')) && sql('SELECT COUNT(*) FROM accesos_registros') === antes, 'el que se le quitó ya no abre solo: el guardia tiene que decir si es suyo');
    await q.fill('#doc-q', 'pedro vega');
    await q.waitForFunction(() => /PEDRO VEGA/.test(document.getElementById('doc-lista').textContent), null, { timeout: 6000 });
    await q.click('#doc-lista [data-doc-persona]');
    ok(/no se llaman igual/.test(await txt(q, '#doc-pregunta')) && /es la misma persona/.test(await txt(q, '#doc-si')), 'si elige a alguien con otro nombre, lo avisa en rojo');
    await q.click('#doc-cancelar');
    await buscar(q, P1);
    await q.waitForSelector('#per-doc-leer');
    // Ligar desde «Buscar persona» un documento que dice otro nombre
    await conBoton('#per-doc-leer', M.ine(INE.nadie), ANCHO.ine);
    ok(await hasta(() => q.dialogos.some(d => /El documento dice «HORACIO ZAMUDIO PALOMO»/.test(d))), 'ligar uno que dice otro nombre: lo avisa antes');
    ok(await hasta(() => sql(`SELECT COUNT(*) FROM personal_documentos WHERE codigo='${P1}' AND vigente=1`) === '2'), 'y si el guardia dice que sí, queda ligado');
    await q.waitForFunction(() => document.querySelectorAll('#per-doc li').length === 2, null, { timeout: 8000 });
    await q.click('#per-cerrar');
    // Con el botón ENTRADA y un desconocido
    await conBoton('.cap.ent', M.licencia(svgQR('https://licencias.ejemplo.mx/validar?folio=SLP99900011')), ANCHO.licencia);
    await q.waitForSelector('#v-doc:not([hidden])', { timeout: 6000 });
    if (CAP) await q.screenshot({ path: CAP + '/doc_dequien_390.png' });
    ok(await q.evaluate(() => { const v = document.querySelector('#v-doc .ventana').getBoundingClientRect(); return v.left >= 0 && v.right <= innerWidth + 1 && v.bottom <= innerHeight + 1; }), 'la ventana cabe en un teléfono');
    await q.click('#doc-cancelar');
    ok(await q.isHidden('#v-doc') && sql('SELECT COUNT(*) FROM accesos_registros') === antes, 'cancelar no registra nada');

    // ══ 9) Sin internet ══
    await T2.ctx.setOffline(true);
    await conBoton('.cap.ent', M.ine({ ...INE.norma, cic: '444555666' }), ANCHO.ine);
    await q.waitForFunction(() => /NORMA ISELA/.test(document.getElementById('hecho').textContent), null, { timeout: 6000 });
    ok(true, 'sin internet, con una INE nueva: la reconoce por su nombre y registra su entrada');
    ok(await q.evaluate(() => JSON.parse(localStorage.getItem('ca_accesos_docof_cola') || '[]').length === 1), 'su liga espera en la tableta');
    await T2.ctx.setOffline(false);
    await q.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(() => regs(P4).endsWith('E') && sql(`SELECT COUNT(*) FROM personal_documentos WHERE codigo='${P4}' AND vigente=1`) === '2', 70000), 'al volver la señal llegan las dos');
    ok(!q.errores.length, 'sin errores en la página' + (q.errores.length ? ': ' + q.errores.join(' | ') : ''));
    await T2.ctx.close();

    // ══ 13) CDU ══
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
    const T3 = await tableta(b, CDU, 'ca_cdu_', S1), c = T3.p;
    await c.waitForFunction(() => window.CA_LECTOR_QR.disponible().then(d => d.motor === 'zxing'), null, { timeout: 15000 });
    await c.click('.cap.ent'); await c.waitForSelector('#lqr:not([hidden])');
    await c.evaluate(([u, a]) => window.__ver(u, a), [M.ine(INE.ramiro, { qr: LIC }), 560]);
    await espera(4000);
    ok(await c.isVisible('#lqr') && !/INE/.test(await txt(c, '#lqr .lqr-sub')) && !(await c.evaluate(() => window.CA_LECTOR_QR.disponible().then(d => d.documento || d.documentoFallo))) && sql('SELECT COUNT(*) FROM accesos_registros', 'ca_prueba_cdu') === '0', 'CDU: la INE no se lee (ni se baja su lector); todo sigue con el QR');
    ok(!c.envios.some(u => /documento-worker|traineddata|docof_v/.test(u)), 'ni pide nada de esto');
    await T3.ctx.close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
