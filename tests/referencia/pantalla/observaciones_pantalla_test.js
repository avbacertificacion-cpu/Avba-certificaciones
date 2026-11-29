// Botón OBSERVACIÓN de la caseta (independiente de la entrada y la salida), con la app simulada, contra la API real local:
//  · el guardia lee la credencial (o escribe el ID), marca qué trae (cadena, reloj…) y escribe un comentario; no es una
//    entrada ni una salida;
//  · otro teléfono de la caseta la recibe y, a la SALIDA de esa persona, pide revisar: «Cumplió / No cumplió»;
//  · a la ENTRADA sólo avisa;
//  · equipo fijo de salida (lectura continua): la cámara se detiene, se pregunta y vuelve a leer sola en el mismo carril
//    (también si nadie contesta; dos personas seguidas se preguntan una tras otra);
//  · sin señal: la observación y su revisión esperan en el teléfono y se suben solas (también desde el inicio de sesión);
//  · sin la app, revisar desde la tarjeta, «Deshacer», lo que ve Administración, y el equipo fijo de modo E no tiene el botón.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const uid = p => p + '-' + crypto.randomBytes(8).toString('hex');

// La app simulada: lectura de una credencial (botones) y lectura continua (equipo fijo)
function app() {
  window.__ev = {}; window.__mostrados = []; window.__continuo = []; window.__opciones = []; window.__lecturas = []; window.__detener = 0;
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  const L = {
    disponible: () => Promise.resolve({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    base: () => Promise.resolve({ cambiada: true }),
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    // como la app: cierra la cámara y avisa «cerrado»
    detener: () => { window.__detener++; setTimeout(() => window.__emitir('cerrado', {}), 300); return Promise.resolve(); },
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
    leer: o => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
    continuo: o => { window.__continuo.push(o); return Promise.resolve({ iniciado: true }); },
    abrir: () => Promise.resolve({})
  };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: L } };
}
async function telefono(b, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (op.app !== false) await ctx.addInitScript(app);
  if (op.esperaSeg) {           // la regla esperaSeg más corta (la mínima, 15 s) para no esperar 90 s en la prueba
    await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async route => {
      const r = await route.fetch(); const j = await r.json();
      j.reglas.observaciones.esperaSeg = op.esperaSeg;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    });
  }
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2500);
  return { ctx, p };
}
const leerCon = async (p, boton, lectura) => {
  await p.evaluate(l => window.__lecturas.push(l), lectura);
  await p.click(boton); await p.waitForTimeout(900);
};
const continua = (p, codigo, nombre) => p.evaluate(([c, n]) => window.__emitir('lectura', { codigo: c, nombre: n, continuo: true, ms: 600 }), [codigo, nombre]);
const ultimo = p => p.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
const texto = async (p, sel) => (await p.textContent(sel) || '').replace(/\s+/g, ' ').trim();
const obsDe = cod => sql(`SELECT CONCAT_WS('|', uid, articulos, usuario, nombre, comentario) FROM accesos_observaciones WHERE codigo = '${cod}' ORDER BY id`);
const revDe = obsUid => sql(`SELECT CONCAT_WS('|', resultado, usuario, nota, registro_uid) FROM accesos_revisiones WHERE observacion_uid = '${obsUid}' ORDER BY id`);
const registros = (cod, tipo) => sql(`SELECT COUNT(*) FROM accesos_registros WHERE TRIM(LEADING '0' FROM codigo) = '${cod}'` + (tipo ? ` AND tipo = '${tipo}'` : ''));

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Ana Sofia Ruiz Paez', empresa: 'Andamios del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00316', nombre: 'Pedro Vega Cruz' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00230', nombre: 'Lucia Mendez Rios' });
  const b = await chromium.launch();

  // ══ 1) El guardia: OBSERVACIÓN con la credencial leída ══
  const K = await telefono(b, ses('punto1'), { esperaSeg: 15 });
  let p = K.p;
  ok(await p.isVisible('.cap.obs') && /OBSERVACIÓN/.test(await texto(p, '.cap.obs')), 'el guardia tiene el botón OBSERVACIÓN, aparte de ENTRADA, SALIDA e INCIDENCIA');
  await p.screenshot({ path: D + 'obs_botones.png' });
  await leerCon(p, '.cap.obs', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', nombreConId: true });
  ok((await p.evaluate(() => window.__opciones[0] && window.__opciones[0].titulo)) === 'OBSERVACIÓN · ACCESO', 'el botón abre el lector con el título «OBSERVACIÓN · ACCESO»');
  ok(await p.isVisible('#v-obs') && (await p.inputValue('#obs-id')) === '00287', 'leída la credencial, se abre la ventana de la observación con su ID');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(p, '#obs-quien')) && /Montajes del Golfo/i.test(await texto(p, '#obs-quien')), 'con su nombre y empresa de la base: ' + await texto(p, '#obs-quien'));
  const chips = await p.$$eval('#obs-tipos button', l => l.map(x => x.textContent));
  ok(chips.join('|') === 'Cadena o collar|Pulsera|Reloj|Anillo|Aretes o piercing|Otro', '«¿Qué trae?» con las opciones de la regla: ' + chips.join(', '));
  await p.click('#obs-guardar'); await p.waitForTimeout(200);
  ok(await p.isVisible('#obs-err') && /Marca qué trae o escribe la observación/.test(await texto(p, '#obs-err')), 'sin marcar nada ni escribir: «Marca qué trae o escribe la observación.»');
  await p.click('#obs-tipos button[data-v="OTRO"]');
  ok(/obligatorio/.test(await texto(p, '#obs-comentario-lbl')), 'con «Otro», el comentario es obligatorio');
  await p.click('#obs-guardar'); await p.waitForTimeout(200);
  ok(/marcaste «Otro»/.test(await texto(p, '#obs-err')), '«Otro» sin escribir qué es: no se guarda');
  await p.click('#obs-tipos button[data-v="OTRO"]');
  await p.click('#obs-tipos button[data-v="CADENA"]'); await p.click('#obs-tipos button[data-v="RELOJ"]');
  await p.fill('#obs-comentario', 'Se le pidió guardarlos en su mochila');
  await p.screenshot({ path: D + 'obs_ventana.png' });
  await p.click('#obs-guardar'); await p.waitForTimeout(400);
  ok(await p.isVisible('#hecho') && /OBSERVACIÓN GUARDADA/.test(await texto(p, '#hecho')) && /Cadena o collar · Reloj/.test(await texto(p, '#hecho')) && /Se revisa a su salida/.test(await texto(p, '#hecho')),
     'confirmación: «OBSERVACIÓN GUARDADA · Cadena o collar · Reloj · Se revisa a su salida»');
  await p.screenshot({ path: D + 'obs_hecho.png' });
  await p.waitForTimeout(2500);
  let o287 = obsDe('00287').split('|');
  ok(o287[1] === 'CADENA,RELOJ' && o287[2] === 'punto1' && o287[3] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && o287[4] === 'Se le pidió guardarlos en su mochila',
     'llegó al servidor con el nombre de la base, a nombre del guardia: ' + o287.slice(1).join(' | '));
  ok(registros('287') === '0', 'no es una entrada ni una salida: no hay ningún registro de 00287');
  ok(sql(`SELECT CONCAT(clase,'|',resultado) FROM accesos_lecturas WHERE uid='${o287[0]}'`) === 'O|CONFIRMADO', 'lo leído queda como evidencia (el nombre confirma el ID)');
  ok(await p.isVisible('#tarjeta-obs') && /1 por revisar/.test(await texto(p, '#tit-obs')) && /CADENA O COLLAR · RELOJ/.test(await texto(p, '#lista-obs')) && /PENDIENTE DE REVISAR/.test(await texto(p, '#lista-obs')),
     'tarjeta «Observaciones · 1 por revisar» con la pendiente');
  ok(/Observación: Cadena o collar · Reloj/.test(await texto(p, '#tarjeta-ultima')), '«Última credencial leída» también la dice');
  // Entra con la observación: sólo se avisa (no se pregunta nada)
  await leerCon(p, '.cap.ent', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  ok(/ENTRADA REGISTRADA/.test(await texto(p, '#hecho')) && /⚠ Observación: Cadena o collar · Reloj \(\d\d:\d\d\) · se revisa a su salida/.test(await texto(p, '#hecho')) && await p.isHidden('#v-rev'),
     'a la ENTRADA la confirmación avisa: ' + (await texto(p, '#hecho')).slice(0, 160));
  await p.waitForTimeout(2000);
  ok(registros('287', 'entrada') === '1', 'la entrada se registró como siempre');
  // Sin credencial que se lea: cerrar el lector abre la ventana para escribir el ID
  await p.click('.cap.obs'); await p.waitForTimeout(700);
  ok(await p.isVisible('#v-obs') && (await p.inputValue('#obs-id')) === '', 'si el lector se cierra sin leer, se puede escribir el ID');
  await p.click('#obs-cancelar'); await p.waitForTimeout(200);
  ok(await p.isHidden('#v-obs'), 'y se puede cancelar');

  // ══ 2) Otro teléfono de la caseta: a la SALIDA pide revisar ══
  const Q = await telefono(b, ses('punto2'));
  let q = Q.p;
  ok(await q.isVisible('#tarjeta-obs') && /CADENA O COLLAR · RELOJ/.test(await texto(q, '#lista-obs')) && /Observó CASETA PUNTO 1/.test(await texto(q, '#lista-obs')),
     'el otro teléfono ya tiene la observación de punto1 (pendiente de revisar)');
  await leerCon(q, '.cap.sal', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  ok(await q.isVisible('#v-rev') && await q.isHidden('#hecho'), 'a la SALIDA se abre la revisión (en vez de la confirmación de siempre)');
  ok(/REVISAR ANTES DE QUE SALGA/.test(await texto(q, '#rev-tit')) && (await texto(q, '#rev-id')) === '00287' && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(q, '#rev-nombre')),
     '«⚠ REVISAR ANTES DE QUE SALGA» con su ID y nombre');
  ok(/Cadena o collar · Reloj/.test(await texto(q, '#rev-lista')) && /Se le pidió guardarlos en su mochila/.test(await texto(q, '#rev-lista')) && /observó CASETA PUNTO 1/.test(await texto(q, '#rev-lista')),
     'dice qué traía, el comentario y quién lo observó: ' + await texto(q, '#rev-lista'));
  ok(/Salida registrada a las \d\d:\d\d/.test(await texto(q, '#rev-sub')), 'y que la salida ya quedó registrada');
  await q.screenshot({ path: D + 'obs_revisar.png' });
  await q.fill('#rev-nota', 'Traía el reloj puesto');
  await q.click('#rev-no'); await q.waitForTimeout(2500);
  const sal287 = sql("SELECT uid FROM accesos_registros WHERE tipo='salida' AND codigo='00287'");
  ok(registros('287', 'salida') === '1' && revDe(o287[0]) === 'N|punto2|Traía el reloj puesto|' + sal287, 'revisión «No cumplió» guardada, ligada a esa salida: ' + revDe(o287[0]));
  ok(/✗ NO CUMPLIÓ/.test(await texto(q, '#lista-obs')) && /Revisó CASETA PUNTO 2/.test(await texto(q, '#lista-obs')) && /Traía el reloj puesto/.test(await texto(q, '#lista-obs')),
     'la tarjeta dice «✗ NO CUMPLIÓ», quién revisó y su nota');
  // Ya revisada: otra salida no vuelve a preguntar
  await leerCon(q, '.cap.sal', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  ok(await q.isHidden('#v-rev') && /SALIDA REGISTRADA/.test(await texto(q, '#hecho')), 'ya revisada: la siguiente salida es como siempre');
  // En el primer teléfono (al volver a abrirse) ya no está pendiente
  await p.reload(); await p.waitForTimeout(3000);
  ok(/✗ NO CUMPLIÓ/.test(await texto(p, '#lista-obs')) && !/por revisar/.test(await texto(p, '#tit-obs')), 'el teléfono de punto1 ya la ve revisada');

  // ══ 3) Equipo fijo de SALIDA (lectura continua): se detiene, pregunta y vuelve a leer solo ══
  await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), codigo: '00412', articulos: 'PULSERA', capturado: ahoraMx(), lugar: 'ACCESO' });
  await p.click('#btn-carril-sal'); await p.waitForTimeout(3500);
  ok((await p.evaluate(() => window.__continuo.length)) === 1, 'punto1 deja su equipo leyendo SALIDAS');
  await p.reload(); await p.waitForTimeout(4500);           // (la observación nueva llega con la consulta de cada minuto; aquí, al recargar)
  ok((await p.evaluate(() => window.__continuo.length)) === 1 && (await p.evaluate(() => localStorage.getItem('ca_accesos_carril'))) === '"salida"', 'al abrir, sigue leyendo SALIDAS solo');
  await continua(p, '00412', 'ANA SOFIA RUIZ PAEZ'); await p.waitForTimeout(700);
  let m = await ultimo(p);
  ok(m && m.titulo === 'SALIDA · REVISAR' && m.color === 'amarillo' && m.sonido === 'aviso' && m.lineas[0] === '⚠ REVISAR: Pulsera', 'la app muestra en amarillo «SALIDA · REVISAR · ⚠ REVISAR: Pulsera»');
  await p.waitForTimeout(2200);
  ok((await p.evaluate(() => window.__detener)) === 1 && await p.isVisible('#v-rev') && /REVISAR ANTES DE QUE SALGA/.test(await texto(p, '#rev-tit')), 'luego la cámara se detiene y la página pregunta si cumplió');
  ok(/vuelve a leer credenciales en \d+ s/.test(await texto(p, '#rev-espera')), 'con la cuenta regresiva: ' + await texto(p, '#rev-espera'));
  ok((await p.evaluate(() => localStorage.getItem('ca_accesos_carril'))) === '"salida"' && await p.isHidden('#fijo-elegir') && /Revisando una observación/.test(await texto(p, '#fijo-estado')),
     'cerrar la cámara para preguntar no le quita el carril (no pide elegir otra vez): ' + await texto(p, '#fijo-estado'));
  ok(registros('412', 'salida') === '1', 'la salida ya quedó registrada');
  await p.screenshot({ path: D + 'obs_fijo.png' });
  await p.click('#rev-si'); await p.waitForTimeout(4500);
  const o412 = obsDe('00412').split('|');
  ok(revDe(o412[0]).startsWith('C|punto1||'), '«Cumplió» guardado: ' + revDe(o412[0]));
  let oc = await p.evaluate(() => window.__continuo);
  ok(oc.length === 2 && oc[1].tipo === 'salida', 'y el equipo vuelve a leer SALIDAS solo');
  // Dos personas con observación, una tras otra: se pregunta por las dos; si nadie contesta, sigue leyendo
  await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), codigo: '00316', articulos: 'ANILLO', capturado: ahoraMx(), lugar: 'ACCESO' });
  await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), codigo: '00230', articulos: 'PULSERA', comentario: 'Pulsera de plata', capturado: ahoraMx(), lugar: 'ACCESO' });
  await p.reload(); await p.waitForTimeout(4500);
  await continua(p, '00316', 'PEDRO VEGA CRUZ'); await p.waitForTimeout(400);
  await continua(p, '00230', 'LUCIA MENDEZ RIOS'); await p.waitForTimeout(2600);
  ok(await p.isVisible('#v-rev') && (await texto(p, '#rev-id')) === '00316' && (await p.evaluate(() => window.__detener)) === 1, 'primero pregunta por la primera persona (00316)');
  await p.click('#rev-despues'); await p.waitForTimeout(500);
  ok(await p.isVisible('#v-rev') && (await texto(p, '#rev-id')) === '00230' && /Pulsera de plata/.test(await texto(p, '#rev-lista')), '«Revisar después»: enseguida pregunta por la segunda (00230)');
  ok((await p.evaluate(() => window.__continuo.length)) === 1, 'mientras tanto la cámara sigue detenida');
  await p.waitForTimeout(17500);
  ok(await p.isHidden('#v-rev') && (await p.evaluate(() => window.__continuo.length)) === 2, 'nadie contestó en 15 s (esperaSeg): la ventana se cierra y el equipo vuelve a leer solo');
  const o316 = obsDe('00316').split('|'), o230 = obsDe('00230').split('|');
  ok(revDe(o316[0]) === '' && revDe(o230[0]) === '' && registros('316', 'salida') === '1' && registros('230', 'salida') === '1', 'las dos salidas quedaron registradas y las dos observaciones siguen pendientes');
  ok(/2 por revisar/.test(await texto(p, '#tit-obs')), 'la tarjeta dice «2 por revisar»');
  ok(!p.errores.length, 'sin errores de JavaScript (punto1)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await K.ctx.close();
  // A la ENTRADA en lectura continua sólo se avisa, sin detener la cámara
  await q.click('#btn-carril-ent'); await q.waitForTimeout(3500);
  await q.reload(); await q.waitForTimeout(4500);           // (las observaciones de otros teléfonos llegan cada minuto; aquí, al recargar)
  await continua(q, '00316', 'PEDRO VEGA CRUZ'); await q.waitForTimeout(2500);
  m = await ultimo(q);
  ok(m && m.titulo === 'ENTRADA REGISTRADA' && m.color === 'amarillo' && m.lineas[0] === '⚠ Observación: Anillo' && (await q.evaluate(() => window.__detener)) === 0 && await q.isHidden('#v-rev'),
     'en la ENTRADA continua: amarillo con «⚠ Observación: Anillo» y la cámara sigue leyendo');
  ok(!q.errores.length, 'sin errores de JavaScript (punto2)' + (q.errores.length ? ': ' + q.errores.join(' | ') : ''));
  await Q.ctx.close();

  // ══ 4) Sin señal: la observación y su revisión esperan en el teléfono; se suben solas (desde el inicio de sesión) ══
  const S = await telefono(b, ses('punto3'));
  const s = S.p;
  await S.ctx.route('**/api/index.php**', r => r.abort('internetdisconnected'));
  await leerCon(s, '.cap.obs', { codigo: '00777', nombre: 'TEODORO SAUCEDO IBARRA', nombreConId: true });
  ok(/no está en la base/.test(await texto(s, '#obs-quien')), 'un ID que no está en la base: lo dice');
  await s.click('#obs-tipos button[data-v="ARETES"]'); await s.click('#obs-guardar'); await s.waitForTimeout(1500);
  ok(/Por enviar/.test(await texto(s, '#lista-obs')) && obsDe('00777') === '', 'sin señal: «Por enviar» y todavía no llega');
  await leerCon(s, '.cap.sal', { codigo: '00777', nombre: 'TEODORO SAUCEDO IBARRA' });
  ok(await s.isVisible('#v-rev') && /Aretes o piercing/.test(await texto(s, '#rev-lista')), 'aun sin señal, a su salida se pregunta (la observación está en el teléfono)');
  await s.click('#rev-si'); await s.waitForTimeout(800);
  let msg = '';
  s.removeAllListeners('dialog'); s.on('dialog', d => { msg += d.message(); d.accept(); });
  await s.click('#atras'); await s.waitForTimeout(1500);
  ok(/login\.html/.test(s.url()), 'el guardia sale con todo pendiente: ' + (msg || s.url()));
  await S.ctx.unroute('**/api/index.php**');
  await s.evaluate(() => window.dispatchEvent(new Event('online'))); await s.waitForTimeout(4500);
  const o777 = obsDe('00777').split('|');
  ok(o777[1] === 'ARETES' && o777[2] === 'punto3' && o777[3] === '', 'con señal, desde el inicio de sesión se sube la observación (a nombre de punto3; sin nombre: no está en la base)');
  ok(revDe(o777[0]).startsWith('C|punto3||') && revDe(o777[0]).split('|')[3] === sql("SELECT uid FROM accesos_registros WHERE codigo='00777' AND tipo='salida'"), 'y su revisión «Cumplió», ligada a la salida: ' + revDe(o777[0]));
  ok(!s.errores.length, 'sin errores de JavaScript (sin señal)' + (s.errores.length ? ': ' + s.errores.join(' | ') : ''));
  await S.ctx.close();

  // ══ 5) Sin la app (navegador): se escribe el ID; revisar desde la tarjeta y «Deshacer» ══
  const N = await telefono(b, ses('punto4'), { app: false });
  const n = N.p;
  await n.click('.cap.obs'); await n.waitForTimeout(400);
  ok(await n.isVisible('#v-obs') && (await n.inputValue('#obs-id')) === '', 'sin la app, el botón abre la ventana para escribir el ID');
  await n.fill('#obs-id', '230'); await n.waitForTimeout(200);
  ok(/LUCIA MENDEZ RIOS/.test(await texto(n, '#obs-quien')) && await n.isVisible('#obs-previas') && /Ya tiene una observación pendiente: Pulsera/.test(await texto(n, '#obs-previas')),
     'al escribirlo sale su nombre y que ya tiene una observación pendiente: ' + await texto(n, '#obs-previas'));
  await n.fill('#obs-comentario', 'Trae un gafete de otra empresa'); await n.click('#obs-guardar'); await n.waitForTimeout(2500);
  ok(sql("SELECT CONCAT_WS('|', articulos, comentario, origen) FROM accesos_observaciones WHERE codigo='230'") === '|Trae un gafete de otra empresa|manual', 'sólo con el comentario también se guarda (origen manual)');
  const filaPulsera = n.locator('#lista-obs li', { hasText: 'Pulsera de plata' });
  await filaPulsera.locator('[data-revisar-obs]').click(); await n.waitForTimeout(300);
  ok(await n.isVisible('#v-rev') && /REVISAR SI CUMPLIÓ/.test(await texto(n, '#rev-tit')) && /Observación pendiente/.test(await texto(n, '#rev-sub')), 'desde la tarjeta se revisa sin una salida: «⚠ REVISAR SI CUMPLIÓ»');
  await n.click('#rev-si'); await n.waitForTimeout(2500);
  ok(revDe(o230[0]).startsWith('C|punto4||'), 'revisión guardada (sin salida ligada): ' + revDe(o230[0]));
  ok(await n.isVisible('#toast button') && /Revisión guardada: cumplió/.test(await texto(n, '#toast')), 'el aviso ofrece «Deshacer»');
  await n.click('#toast button'); await n.waitForTimeout(2500);
  ok(revDe(o230[0]) === '' && /PENDIENTE DE REVISAR/.test(await n.locator('#lista-obs li', { hasText: 'Pulsera de plata' }).innerText()), '«Deshacer»: se quita la revisión y vuelve a quedar pendiente');
  // El servidor no acepta una revisión (p. ej. la cuenta se desactivó): se dice en la tarjeta, con «Descartar» o «Reintentar»
  const filaP = () => n.locator('#lista-obs li', { hasText: 'Pulsera de plata' });
  await n.route('**/api/index.php', r => (r.request().postData() || '').includes('OBSERVACION_REVISAR')
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'No se pudo guardar (prueba)' }) }) : r.fallback());
  await filaP().locator('[data-revisar-obs]').click(); await n.waitForTimeout(300);
  await n.click('#rev-no'); await n.waitForTimeout(2500);
  let fp = await filaP().innerText();
  ok(/No se aceptó/.test(fp) && /No se pudo guardar \(prueba\)/.test(fp) && await filaP().locator('[data-reintentar]').count() === 1 && /Descartar la revisión/.test(fp) && revDe(o230[0]) === '',
     'una revisión que el servidor no aceptó: «No se aceptó», con «Reintentar» y «Descartar la revisión»');
  await filaP().locator('[data-descartar]').click(); await n.waitForTimeout(800);
  ok(/PENDIENTE DE REVISAR/.test(await filaP().innerText()), '«Descartar la revisión»: la observación vuelve a quedar pendiente');
  await filaP().locator('[data-revisar-obs]').click(); await n.waitForTimeout(300);
  await n.click('#rev-no'); await n.waitForTimeout(2500);
  await n.unroute('**/api/index.php');
  await filaP().locator('[data-reintentar]').click(); await n.waitForTimeout(3000);
  ok(revDe(o230[0]).startsWith('N|punto4||') && /✗ NO CUMPLIÓ/.test(await filaP().innerText()), '«Reintentar» con el servidor de vuelta: se guarda «No cumplió»: ' + revDe(o230[0]));
  ok(!n.errores.length, 'sin errores de JavaScript (sin la app)' + (n.errores.length ? ': ' + n.errores.join(' | ') : ''));
  await N.ctx.close();

  // ══ 6) Administración ══
  const A = await telefono(b, ses('admin'), { app: false, escritorio: true });
  const a = A.p;
  ok(await a.isVisible('#tarjeta-obs') && /por revisar/.test(await texto(a, '#tit-obs')) && /ANILLO/.test(await texto(a, '#lista-obs')) && /PULSERA/.test(await texto(a, '#lista-obs')),
     'Administración ve las observaciones pendientes: ' + await texto(a, '#tit-obs'));
  ok(/TEODORO SAUCEDO IBARRA \(leído por la cámara\)/.test(await a.locator('#lista-obs li', { hasText: '00777' }).innerText()),
     'de quien no está en la base, el nombre es sólo lo que leyó la cámara y se dice: «(leído por la cámara)»');
  await a.screenshot({ path: D + 'obs_admin.png', fullPage: true });
  await a.click('#f-planta'); await a.waitForTimeout(600);
  await a.fill('#planta-buscar', '287'); await a.press('#planta-buscar', 'Enter'); await a.waitForTimeout(1500);
  ok(await a.isVisible('#per-obs') && /Observaciones \(1\)/.test(await texto(a, '#per-obs')) && /CADENA O COLLAR · RELOJ/.test(await texto(a, '#per-obs'))
     && /✗ NO CUMPLIÓ/.test(await texto(a, '#per-obs')) && /Traía el reloj puesto/.test(await texto(a, '#per-obs')), 'en el historial de la persona: su observación con la revisión: ' + (await texto(a, '#per-obs')).slice(0, 200));
  await a.screenshot({ path: D + 'obs_persona.png' });
  ok(!a.errores.length, 'sin errores de JavaScript (Administración)' + (a.errores.length ? ': ' + a.errores.join(' | ') : ''));
  await A.ctx.close();

  // ══ 7) Equipo fijo de modo E: sin el botón ══
  const F = await telefono(b, ses('fijo.entrada', { modo: 'E', turno: '' }));
  ok(await F.p.isHidden('.cap.obs') && await F.p.isHidden('#btn-obs-ultima'), 'la cuenta de equipo fijo (sólo entradas) no tiene el botón OBSERVACIÓN');
  await F.ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
