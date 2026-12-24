// TMZ: LA CASETA AUTORIZA O NIEGA LA ENTRADA de una persona (regla tarjeta.guardiaAutoriza; cuidado 57). Pedido del usuario: «Necesito que caseta en
// Tamazunchale también pueda autorizar o denegar entradas».
//  1) El servidor: el guardia y Administración, sí; con la contraseña (autorizar) o el motivo (negar); sólo a quien está en la base y sólo eso.
//  2) La cámara: el rojo trae «Autorizar su entrada» → contraseña → entra y queda registrada. Cancelar regresa a leer.
//  3) La cámara: el verde trae «Guardia: DENEGAR» → motivo → ya no entra y se quita la entrada que se acaba de registrar.
//  4) «Buscar persona»: el botón que toca. 5) Un veto sigue mandando. 6) Lo que ve el administrador de la planta. 7) Sin señal y sin la regla.
// Contra la planta TMZ con sus reglas de verdad (plantas.sh); la cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const TMZ = 'http://localhost:8796/controlaccesos-tmz/', REGLAS = '/tmp/ca-plantas/controlaccesos-tmz/api/plantas/tmz.json', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_tmz -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(TMZ + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
let nUid = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++nUid).padStart(5, '0')}`;
const hace = min => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const regs = c => sql(`SELECT GROUP_CONCAT(tipo ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${c}'`).replace('NULL', '');
const ultimo = c => sql(`SELECT CONCAT(tipo, '|', lugar, '|', usuario, '|', origen) FROM accesos_registros WHERE codigo='${c}' ORDER BY capturado DESC, id DESC LIMIT 1`);
const reg = (tok, d) => post('ACCESO_REGISTRAR', tok, { uid: uid('srv'), capturado: hace(0), lugar: 'ACCESO', origen: 'tarjeta', ...d });

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d'); window.__cam = { img: null, abierta: 0 };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    const i = window.__cam.img; if (i) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(i, 220, 790, 280, 280); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
    window.__cam.abierta++; if (sessionStorage.getItem('sin-camara')) throw Object.assign(new Error('sin cámara'), { name: 'NotFoundError' }); return lienzo.captureStream(15); };
}
async function equipo(b, rol, usuario, nombre, { ancho = 800, alto = 1280, modo, sinCamara } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 900, hasTouch: ancho < 900, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {               // la credencial vista dos veces: 2 s en lugar de 5 minutos
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.entradaSalidaMin = 0.03; await rt.fulfill({ response: resp, json: j }); } catch (e) { rt.abort().catch(() => {}); } });
  await ctx.addInitScript(([s, modo, sin]) => {
    if (sin) sessionStorage.setItem('sin-camara', '1');
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_tmz_sesion', JSON.stringify(s)); if (modo !== undefined && modo !== null) localStorage.setItem('ca_tmz_accesos_modo_equipo', JSON.stringify(modo)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 2500;
  }, [{ token: 'tok-' + usuario, rol, usuario, nombre, turno: '', modo: '', llave_envio: llave(usuario), expira: '2099-01-01 00:00:00' }, modo, sinCamara]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(TMZ + 'accesos.html');
  await p.waitForFunction(() => !!window.jsQR && !!JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'), null, { timeout: 12000 });
  await p.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 6; }, null, { timeout: 12000 });
  return { ctx, p };
}
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const panel = p => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden ? null : { clase: x.className.replace('lqr-panel ', '').replace('con-acc', '').trim(), texto: x.textContent.replace(/\s+/g, ' '), botones: [...x.querySelectorAll('[data-accion]')].map(b => b.textContent) }; });
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
async function pasar(p, qr, re = 'REGISTRAD|NEGADO|ADENTRO') {
  await sinPanel(p); await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await esperaPanel(p, re); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const otraVez = () => espera(6600);                                             // la misma credencial, hasta que la cámara dejó de verla 6 s
async function salir(p) {
  await sinPanel(p); const c = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await p.mouse.down(); await espera(2600); await p.mouse.up();
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
}
const seVen = (p, l) => p.evaluate(l => l.filter(s => { const e = document.querySelector(s); return e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden'; }), l);

(async () => {
  const b = await chromium.launch(), original = fs.readFileSync(REGLAS, 'utf8'), CLAVE = 'prueba-local';
  try {
    let r = await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', correos: 'obra@montajes-demo.com' });
    const M = r.clave || sql('SELECT clave FROM base_empresas LIMIT 1'), id = {};
    for (const [k, nombre, apto, nota] of [['ramiro', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'SI', ''], ['lucia', 'LUCIA FERNANDA OCHOA MIRELES', 'NO', 'Falta su examen médico'], ['pedro', 'PEDRO VEGA CRUZ', '', 'Confirmar nombre: ¿VEJA?'],
      ['norma', 'NORMA ISELA TREVIÑO GARZA', 'NO', 'Sin contrato'], ['jorge', 'JORGE ALBERTO CANTU SALAZAR', 'NO', 'Baja'], ['ana', 'ANA PAULINA ESCOBEDO RIVAS', 'SI', '']]) {
      await post('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: M, nombre, apto, nota }); id[k] = sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`);
    }
    ok(Object.values(id).every(x => /^3\d{4}$/.test(x)), 'seis personas en la base: ' + Object.values(id).join(', '));
    const base = k => sql(`SELECT CONCAT(apto, '|', nota, '|', reviso) FROM base_personas WHERE codigo='${id[k]}'`);
    const caseta = (k, apto, x = {}, tok = 'tok-punto1') => post('CASETA_APTO', tok, { codigo: id[k] || k, apto, ...x });

    // ══ 1) El servidor ══
    r = await caseta('norma', 'SI'); ok(r.codigo === 'CONTRASENA' && /^NO\|/.test(base('norma')), 'autorizar sin la contraseña, no: ' + r.message);
    r = await caseta('norma', 'SI', { password: 'otra' }); ok(r.codigo === 'CONTRASENA' && /^NO\|/.test(base('norma')), 'ni con otra: ' + r.message);
    r = await caseta('norma', 'SI', { password: CLAVE, motivo: 'Lo dijo la planta por teléfono' });
    ok(r.status === 'success' && r.dn === null && base('norma') === 'SI|Autorizó la caseta: Lo dijo la planta por teléfono (estaba NO APTO: Sin contrato)|CASETA PUNTO 1', 'con la suya, sí; queda quién, por qué y qué decía antes: ' + base('norma'));
    r = await caseta('norma', 'NO', {}); ok(r.status === 'error' && /por qué/.test(r.message) && /^SI\|/.test(base('norma')), 'negar sin motivo, no');
    r = await caseta('norma', 'NO', { motivo: '=Aliento alcohólico' }); ok(r.status === 'success' && r.dn === 'NO APTO · ALIENTO ALCOHÓLICO' && base('norma') === 'NO|Aliento alcohólico|CASETA PUNTO 1', 'con motivo, sí (y nunca queda como fórmula en la hoja): ' + base('norma'));
    r = await caseta('pedro', 'SI', { password: CLAVE }); ok(r.status === 'success' && base('pedro') === 'SI|Confirmar nombre: ¿VEJA?|CASETA PUNTO 1', 'autorizar a quien no se había revisado no pierde lo que hay que confirmar: ' + base('pedro'));
    await post('BASE_PERSONA_APTO', 'tok-planta', { ids: [id.pedro], apto: '' });
    r = await caseta('39999', 'SI', { password: CLAVE }); ok(r.codigo === 'NO_ESTA', 'quien no está en la base no se autoriza aquí: ' + r.message);
    r = await caseta('norma', 'SI', { password: CLAVE }, 'tok-admin'); ok(r.status === 'success', 'Administración, que registra como la caseta, también');
    for (const t of ['tok-planta', 'tok-cliente', 'tok-medico']) { r = await caseta('norma', 'NO', { motivo: 'No debe' }, t); ok(r.status === 'error' && /^SI\|/.test(base('norma')), t.slice(4) + ', por aquí no'); }
    for (const [a, d] of [['BASE_EMPRESAS', {}], ['BASE_PERSONA_APTO', { ids: [id.lucia], apto: 'SI' }], ['BASE_PERSONA_GUARDAR', { empresa: M, nombre: 'OTRA PERSONA NUEVA', apto: 'SI' }], ['BASE_PERSONA_QUITAR', { id: id.lucia }], ['BASE_EMPRESAS_ENVIAR', { empresa: M }]]) {
      r = await post(a, 'tok-punto1', d); ok(r.status === 'error', 'el guardia no puede ' + a); }
    ok(/^NO\|/.test(base('lucia')) && sql("SELECT COUNT(*) FROM base_personas") === '6', 'y nada de eso cambió');
    const sin = JSON.parse(original); sin.tarjeta.guardiaAutoriza = false; fs.writeFileSync(REGLAS, JSON.stringify(sin));
    r = await caseta('lucia', 'SI', { password: CLAVE }); fs.writeFileSync(REGLAS, original); ok(r.status === 'error' && /^NO\|/.test(base('lucia')), 'con la regla apagada, tampoco: ' + r.message);

    // ══ 2) La cámara: el rojo se autoriza ahí mismo ══
    const G = await equipo(b, 'ACCESOS', 'punto1', 'CASETA PUNTO 1', { modo: 'A' }), p = G.p, foto = async n => { if (CAP) await p.screenshot({ path: `${CAP}/caseta_autoriza_${n}.png` }); };
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    const tocar = async a => { await p.click(`#lqr .lqr-panel [data-accion="${a}"]`); await p.waitForSelector('#v-aut:not([hidden])', { timeout: 6000 }); }, err = () => txt(p, '#aut-err');
    let x = await pasar(p, id.lucia);
    ok(x.clase === 'rojo' && /NO APTO · FALTA SU EXAMEN MÉDICO/.test(x.texto) && x.botones.join() === '✔ Autorizar su entrada' && regs(id.lucia) === '', 'no apta: rojo, y el guardia puede autorizarla'); await foto('rojo');
    await tocar('autorizar'); await foto('ventana');
    ok(/LUCIA FERNANDA/.test(await txt(p, '#aut-quien')) && /FALTA SU EXAMEN/.test(await txt(p, '#aut-tx')) && await p.isVisible('#aut-pass') && !await p.isVisible('#aut-quitar'), 'dice quién es, por qué no podía y pide la contraseña');
    await p.click('#aut-cancelar'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 9000 }); ok(/^NO\|/.test(base('lucia')), 'Cancelar no cambia nada y la cámara regresa sola');
    await otraVez(); await pasar(p, id.lucia, 'NEGADO'); await tocar('autorizar');
    await p.click('#aut-ok'); ok(/contraseña/.test(await err()), 'sin contraseña no autoriza'); await p.fill('#aut-pass', 'otra'); await p.click('#aut-ok'); await p.waitForFunction(() => /incorrecta|no es|contraseña/i.test(document.getElementById('aut-err').textContent) && !document.getElementById('aut-ok').disabled);
    ok(/^NO\|/.test(base('lucia')), 'con una mala, tampoco: ' + await err());
    await p.fill('#aut-motivo', 'Ya trajo su examen'); await p.fill('#aut-pass', CLAVE); await p.click('#aut-ok'); await p.waitForSelector('#hecho:not([hidden])', { timeout: 9000 });
    ok(/ENTRADA/.test(await txt(p, '#hecho')) && await hasta(() => regs(id.lucia) === 'entrada') && /^SI\|Autorizó la caseta: Ya trajo su examen/.test(base('lucia')), 'con la suya: autorizada y su entrada registrada'); await foto('hecho');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 }); x = await pasar(p, id.lucia); ok(x.clase === 'azul' && await hasta(() => regs(id.lucia) === 'entrada,salida'), 'la cámara regresa y al volver a pasar es su salida');

    // ══ 3) La cámara: el verde se niega ahí mismo ══
    x = await pasar(p, id.ramiro); ok(x.clase === 'verde' && x.botones.join() === 'Voy de SALIDA,Guardia: DENEGAR', 'apta: verde, con «Guardia: DENEGAR»'); await foto('verde');
    await hasta(() => regs(id.ramiro) === 'entrada'); await tocar('denegar'); await foto('negar');
    ok(!await p.isVisible('#aut-pass') && await p.isChecked('#aut-quitar') && /No pasó: quitar la entrada/.test(await txt(p, '#aut-quitar-t')), 'pide el motivo y ofrece quitar la entrada que se acaba de registrar');
    await p.click('#aut-ok'); ok(/por qué/.test(await err()) && /^SI\|/.test(base('ramiro')), 'sin motivo no');
    await p.fill('#aut-motivo', 'Aliento alcohólico'); await p.click('#aut-ok');
    ok(await hasta(() => /^NO\|Aliento alcohólico\|CASETA/.test(base('ramiro')) && regs(id.ramiro) === ''), 'negada, y su entrada se quitó: ' + base('ramiro') + ' · ' + regs(id.ramiro));
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 }); x = await pasar(p, id.ramiro); ok(x.clase === 'rojo' && /ALIENTO ALCOHÓLICO/.test(x.texto) && regs(id.ramiro) === '', 'si lo vuelve a intentar: rojo con el motivo');
    // Corregir sigue igual
    x = await pasar(p, id.ana); await hasta(() => regs(id.ana) === 'entrada'); await espera(400); await p.click('#lqr .lqr-panel [data-accion="salida"]'); await esperaPanel(p, 'SALIDA REGISTRADA'); ok(await hasta(() => regs(id.ana) === 'salida'), '«Voy de SALIDA» sigue corrigiendo como siempre');

    // ══ 5) Un veto sigue mandando ══
    await post('VETO_AGREGAR', 'tok-admin', { codigo: id.jorge, motivo: 'Agresión a un guardia' }); await post('CASETA_APTO', 'tok-punto1', { codigo: id.jorge, apto: 'SI', password: CLAVE });
    x = await pasar(p, id.jorge); ok(x.clase === 'rojo' && /VETADA/.test(x.texto) && !x.botones.length && regs(id.jorge) === '', 'autorizada pero vetada: no entra, y aquí no hay botón');
    x = await pasar(p, '39999'); ok(x.clase === 'rojo' && !x.botones.length, 'quien no está en la base: rojo, sin botón');

    // ══ 4) «Buscar persona» ══
    await salir(p); await p.evaluate(() => { document.querySelector('.fondo:not([hidden])') || 0; });
    const abrir = async k => { await p.evaluate(() => { const v = document.getElementById('v-persona'); if (v) v.hidden = true; }); await p.fill('#buscar-q', id[k]).catch(() => {}); await p.press('#buscar-q', 'Enter'); await p.waitForSelector('#v-persona:not([hidden])', { timeout: 9000 }); await p.waitForFunction(() => !/Consultando/.test(document.getElementById('per-resumen').textContent), null, { timeout: 9000 }); await espera(300);
      return p.$$eval('#per-ficha .btn', l => l.map(e => e.textContent.trim())); };
    let bot = await abrir('pedro'); ok(bot.includes('✔ Autorizar su entrada') && !bot.some(t => /Vetar|Denegar/.test(t)), 'sin revisar: «Autorizar su entrada» (' + bot.join(' · ') + ')'); await foto('ficha');
    await p.click('#per-ficha [data-aut=SI]'); await p.fill('#aut-pass', CLAVE); await p.click('#aut-ok'); await p.waitForSelector('#per-ficha [data-aut=NO]', { timeout: 9000 });
    ok(/^SI\|/.test(base('pedro')) && regs(id.pedro) === '', 'autorizada desde ahí (sin registrar nada) y el botón cambia a «Denegar su entrada»');
    await p.click('#per-ficha [data-aut=NO]'); ok(!await p.isVisible('#aut-quitar'), 'no acaba de entrar: no ofrece quitar nada'); await p.fill('#aut-motivo', 'Lo pidió la planta'); await p.click('#aut-ok'); await p.waitForSelector('#per-ficha [data-aut=SI]', { timeout: 9000 }); ok(/^NO\|Lo pidió la planta/.test(base('pedro')), '…y se le puede volver a negar');
    // ══ 7) Sin señal ══
    await G.ctx.setOffline(true); await p.click('#per-ficha [data-aut=SI]'); await espera(300); ok(!await p.isVisible('#v-aut'), 'sin señal no se autoriza: avisa'); await G.ctx.setOffline(false);
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await G.ctx.close();

    // ══ 6) El administrador de la planta lo ve ══
    const c = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }); await c.addInitScript(s => localStorage.setItem('ca_tmz_sesion', JSON.stringify(s)), { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'PLANTA', expira: '2099-01-01 00:00:00', plantas: [] });
    const w = await c.newPage(); await w.goto(TMZ + 'base-empresas.html'); await w.waitForFunction(() => /la revisó CASETA PUNTO 1/.test(document.body.textContent), null, { timeout: 9000 }).catch(() => {}); ok(/la revisó CASETA PUNTO 1/.test(await w.textContent('body')), 'en «Personal por empresa» dice que la revisó la caseta');
    r = await post('BASE_EMPRESAS', 'tok-planta', {}); const pp = r.empresas[0].personas.find(z => z.id === id.ramiro.replace(/^0+/, '')); ok(pp && pp.apto === 'NO' && pp.reviso === 'CASETA PUNTO 1' && pp.nota === 'Aliento alcohólico', 'el administrador de la planta ve que la negó la caseta, y por qué');
    r = await post('BASE_PERSONA_APTO', 'tok-planta', { ids: [id.ramiro], apto: 'SI' }); ok(r.status === 'success' && /^SI\|\|PLANTA|^SI\|/.test(base('ramiro')), '…y lo puede cambiar'); await c.close();
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  fs.writeFileSync(REGLAS, original); await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN'); process.exit(fallas ? 1 : 0);
})();
