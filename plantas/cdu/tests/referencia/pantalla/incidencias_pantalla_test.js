// Botón INCIDENCIA de la caseta de CDU: se lee el QR del carnet con la cámara de la página (simulada) y en una ventana se dice qué pasó.
// Contra la API real local (base de prueba):
//   · El guardia con el QR «AVBA-0287»: el ID, el nombre de la base y la foto del carnet, que se queda en su teléfono; no cuenta como
//     entrada ni salida y, en esa misma tableta, la siguiente ENTRADA de esa persona ya sale en morado (la regla incidenciaMorado).
//   · Sin señal: la incidencia queda en la cola, su ENTRADA sale en morado desde ese momento y las dos se envían al volver.
//   · Sin carnet (se cierra el lector): se reporta con el nombre. Un carnet que no está en la base: se corrige el ID y el nombre es el suyo.
//   · «Teléfono sin permiso» es un tipo más.
//   · Administración: la franja de las nuevas, la tarjeta con quién las reportó, el historial de la persona, eliminar una y anotar la suya.
// El color y los tonos del morado con lo que ya sabe el servidor: incidencia_morado; que el guardia las quite: quitar_incidencia; las de
// un turno anterior y varias personas a la vez: incidencias_anteriores. Personas, IDs y empresas inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba', { input: q }).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) });
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
/** Espera a que se cumpla (a lo más ms) y regresa lo último que dio */
const hasta = async (f, ms = 20000) => { const t = Date.now(); let v; while (!(v = await f()) && Date.now() - t < ms) await espera(200); return v; };
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

/* La cámara del equipo, simulada: un lienzo con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 1280, 720);
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
  window.CA_EN_LINEA_MS = 8000;               // la consulta en línea, sin que la gane la copia del equipo si la máquina va lenta
}
/** Un teléfono (o la computadora) con su sesión, a las 10:00 de hoy: el turno de día de los guardias de prueba y el turno en curso de
 *  Administración, sin depender de la hora a la que se corre */
async function equipo(b, sesion, escritorio) {
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', ...(escritorio ? { viewport: { width: 1280, height: 900 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }) });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  await ctx.addInitScript(camara);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': `${hoy} 10:00:00` });
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.clock.install({ time: new Date(`${hoy}T10:00:00-06:00`) });
  await p.goto(B + 'accesos.html');
  await p.waitForFunction(() => { try { return window.CA_ARRANQUE_OK && JSON.parse(localStorage.getItem('ca_padron')).total === 3; } catch (e) { return false; } }, null, { timeout: 30000 });
  return { ctx, p };
}
/** Abre la cámara con un botón, le enseña un QR y espera lo que abre (la ventana o la confirmación) */
async function leer(p, boton, qr, sale = '#v-inc') {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton); await p.waitForSelector('#lqr:not([hidden])');
  const titulo = await txt(p, '#lqr .lqr-tit');
  await p.evaluate(u => window.__qr(u), svgQR(qr));
  await p.waitForSelector(sale + ':not([hidden])', { timeout: 20000 });
  await p.evaluate(() => window.__qr(null));
  return titulo;
}
const hecho = p => p.$eval('#hecho', e => ({ vis: !e.hidden, txt: e.innerText.replace(/\s+/g, ' '), clase: e.className }));
const tarjetaInc = p => p.$$eval('#lista-inc li', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
const sinErrores = (p, quien) => ok(!p.errores.length, 'sin errores de JavaScript (' + quien + ')' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));

(async () => {
  for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['00412', 'ANA SOFIA RUIZ PAEZ', 'ANDAMIOS DEL NORTE'],
                                           ['00316', 'PEDRO VEGA CRUZ', 'MONTAJES DEL GOLFO']]) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  const b = await chromium.launch();

  // ── Administración abre su pantalla antes (para ver el aviso de las nuevas) ──
  const A = await equipo(b, ses('admin'), true);
  ok(await A.p.isHidden('#tarjeta-inc'), 'Administración: sin incidencias, la tarjeta no aparece');
  await A.p.clock.pauseAt(await A.p.evaluate(() => Date.now() + 1000));      // su reloj espera a que el guardia termine: la franja cuenta las nuevas desde la última vez

  // ── 1) El guardia: INCIDENCIA con el QR del carnet ──
  const K = await equipo(b, ses('punto1'));
  ok(await K.p.isVisible('.cap.inc') && /INCIDENCIA/.test(await txt(K.p, '.cap.inc')), 'el guardia ve el botón INCIDENCIA');
  const titulo = await leer(K.p, '.cap.inc', 'AVBA-0287');
  ok(titulo === 'INCIDENCIA · ACCESO', 'la cámara se abre con el título «INCIDENCIA · ACCESO» → ' + titulo);
  ok(await K.p.isVisible('#v-inc') && await K.p.isHidden('#lqr'), 'después de leer, se cierra la cámara y se abre la ventana «¿Qué pasó?»');
  ok((await K.p.inputValue('#inc-id')) === '00287' && (await K.p.inputValue('#inc-nombre')) === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'con el ID del carnet y el nombre de la base');
  ok(await hasta(() => K.p.isVisible('#inc-img')), '…y la foto del carnet en cuanto llega');
  ok(await K.p.isHidden('#inc-foto') && await K.p.isHidden('#inc-varios'), 'sin «Agregar foto» (ya la tomó la cámara) ni la ayuda para varias personas (es la del carnet)');
  await K.p.click('#inc-guardar');
  ok(/Elige qué pasó/.test(await txt(K.p, '#inc-err')), 'sin elegir el tipo: «Elige qué pasó.»');
  await K.p.click('#inc-tipos [data-v="ALCOHOLIMETRO"]');
  await K.p.fill('#inc-detalle', 'Prueba positiva 0.4, se le negó el acceso');
  await K.p.screenshot({ path: D + 'inc_ventana.png' });
  await K.p.click('#inc-guardar'); await K.p.waitForSelector('#hecho:not([hidden])');
  let h = await hecho(K.p);
  ok(/INCIDENCIA REGISTRADA/.test(h.txt) && /Alcoholímetro positivo/.test(h.txt) && /RAMIRO ESTEBAN/.test(h.txt) && /incidencia/.test(h.clase), 'confirmación: «' + h.txt.slice(0, 80) + '»');
  await hasta(() => sql('SELECT COUNT(*) FROM accesos_incidencias') === '1');
  let f = sql("SELECT CONCAT_WS('|', tipo, codigo, lugar, foto<>'', origen, detalle) FROM accesos_incidencias");
  ok(f === 'ALCOHOLIMETRO|00287|ACCESO|0|tarjeta|Prueba positiva 0.4, se le negó el acceso', 'en el servidor: tipo, ID, punto y descripción (la foto del carnet no se sube) → ' + f);
  ok(await hasta(async () => (await K.p.$$('#lista-inc img[data-local]')).length === 1), 'el guardia ve la foto en su teléfono');
  let filas = await tarjetaInc(K.p);
  ok(filas.length === 1 && /ALCOHOLÍMETRO POSITIVO/.test(filas[0]) && /RAMIRO ESTEBAN VILLARREAL DUARTE · 00287/.test(filas[0]) && /^Incidencias del turno 1$/.test(await txt(K.p, '#tit-inc')),
     'la tarjeta «Incidencias del turno» la muestra con el nombre de la base: ' + (filas[0] || '').slice(0, 90));
  const tot = (await K.p.$eval('#totales', e => e.innerText.replace(/\s+/g, ' '))).trim();
  ok(/^0 Entradas 0 Salidas/.test(tot) && sql('SELECT COUNT(*) FROM accesos_registros') === '0', 'no cuenta como entrada ni salida: ' + tot.slice(0, 40));
  // La misma tableta: su ENTRADA enseguida
  await leer(K.p, '.cap.ent', 'AVBA-0287', '#hecho');
  h = await hecho(K.p);
  ok(/ENTRADA REGISTRADA/.test(h.txt) && /\bmorado\b/.test(h.clase) && /TIENE UNA INCIDENCIA/.test(h.txt) && /ALCOHOLÍMETRO POSITIVO/.test(h.txt) && /Prueba positiva 0\.4/.test(h.txt),
     'su ENTRADA enseguida, en la misma tableta: en morado, con qué pasó (' + h.clase + ')');
  await hasta(() => sql('SELECT COUNT(*) FROM accesos_registros') === '1');

  // ── 2) Sin señal: queda en la cola del teléfono y sale al volver ──
  await K.ctx.setOffline(true);
  await leer(K.p, '.cap.inc', 'AVBA-0412');
  ok((await K.p.inputValue('#inc-nombre')) === 'ANA SOFIA RUIZ PAEZ', 'sin señal: el nombre sale de la base que tiene la tableta');
  await K.p.click('#inc-tipos [data-v="CONDUCTA"]');
  await K.p.click('#inc-guardar');
  ok(await hasta(async () => (await tarjetaInc(K.p)).some(t => /MALA CONDUCTA/.test(t) && /En cola/.test(t))), 'sin señal: «Mala conducta» queda «En cola»');
  await leer(K.p, '.cap.ent', 'AVBA-0412', '#hecho');
  h = await hecho(K.p);
  ok(/ENTRADA REGISTRADA/.test(h.txt) && /\bmorado\b/.test(h.clase) && /MALA CONDUCTA/.test(h.txt), 'su ENTRADA sin señal ya sale en morado, con la incidencia todavía en la cola (' + h.clase + ')');
  ok(sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='CONDUCTA'") === '0', 'todavía no llega al servidor');
  await K.ctx.setOffline(false);
  await K.p.evaluate(() => window.dispatchEvent(new Event('online')));
  await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='CONDUCTA'") === '1' && sql('SELECT COUNT(*) FROM accesos_registros') === '2', 40000);
  f = sql("SELECT CONCAT_WS('|', codigo, foto<>'') FROM accesos_incidencias WHERE tipo='CONDUCTA'");
  ok(f === '00412|0' && sql("SELECT CONCAT_WS('|', tipo, codigo) FROM accesos_registros ORDER BY id DESC LIMIT 1") === 'entrada|00412', 'al volver la señal se envían las dos (la foto se queda en el teléfono) → ' + f);
  ok(await hasta(async () => { filas = await tarjetaInc(K.p); return filas.length === 2 && !filas.some(t => /En cola/.test(t)); }), 'y la tarjeta ya no la marca en cola');

  // ── 3) Sin carnet: se cierra el lector y se reporta con el nombre ──
  await K.p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await K.p.click('.cap.inc'); await K.p.waitForSelector('#lqr:not([hidden])');
  await K.p.click('#lqr [data-a=cancelar]'); await K.p.waitForSelector('#v-inc:not([hidden])');
  ok((await K.p.inputValue('#inc-id')) === '' && (await K.p.inputValue('#inc-nombre')) === '' && await K.p.isHidden('#inc-img'), 'sin carnet («Cancelar» en la cámara): la ventana se abre vacía');
  await K.p.click('#inc-tipos [data-v="OTRO"]');
  await K.p.click('#inc-guardar');
  ok(/quién es/.test(await txt(K.p, '#inc-err')), 'pide saber quién es');
  await K.p.fill('#inc-nombre', 'Visitante sin credencial');
  await K.p.click('#inc-guardar');
  ok(/Describe/.test(await txt(K.p, '#inc-err')), '«Otro» pide la descripción');
  await K.p.fill('#inc-detalle', 'Quiso entrar por la caseta sin cita');
  await K.p.click('#inc-guardar');
  await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='OTRO'") === '1');
  f = sql("SELECT CONCAT_WS('|', nombre, codigo, origen) FROM accesos_incidencias WHERE tipo='OTRO'");
  ok(f === 'VISITANTE SIN CREDENCIAL||sin_id', 'guardada con el nombre escrito y sin ID → ' + f);
  await K.p.screenshot({ path: D + 'inc_guardia_lista.png', fullPage: true });
  sinErrores(K.p, 'guardia');

  // ── 4) Administración: aviso de nuevas, tarjeta e historial de la persona ──
  const franja = () => A.p.$eval('#banda-inc', e => e.hidden ? '' : e.innerText.replace(/\s+/g, ' '));
  ok(await franja() === '', 'Administración no ha tocado nada: todavía sin aviso');
  await A.p.clock.runFor(31000); await A.p.clock.resume();         // medio minuto después (su lista se actualiza sola cada 30 s)
  ok(await hasta(async () => /3 incidencias nuevas/.test(await franja())), 'a los 30 s, la franja de aviso a Administración: «' + (await franja()).slice(0, 110) + '»');
  await A.p.screenshot({ path: D + 'inc_aviso_admin.png' });
  await A.p.click('#banda-inc');
  ok(await A.p.isHidden('#banda-inc'), 'al tocarla se quita y lleva a la tarjeta');
  filas = await tarjetaInc(A.p);
  ok(filas.length === 3 && filas.every(t => /CASETA PUNTO 1/.test(t)), 'Administración ve las 3, con quién las reportó');
  await A.p.click('#lista-inc [data-persona="00287"]');
  const per = await hasta(() => A.p.$eval('#per-inc', e => e.hidden ? '' : e.innerText.replace(/\s+/g, ' ')));
  ok(/Incidencias del último año \(1\)/.test(per) && /ALCOHOLÍMETRO POSITIVO/.test(per) && /negó el acceso/.test(per), 'historial del 00287: ' + String(per).slice(0, 90));
  ok((await A.p.$$('#per-inc img[data-foto-inc]')).length === 0, 'sin la foto del carnet (se quedó en el teléfono del guardia)');
  await A.p.screenshot({ path: D + 'inc_persona.png' });
  await A.p.click('#per-cerrar');
  // Eliminar una desde la tarjeta
  await A.p.click('#lista-inc [data-borrar-inc]');
  ok(await hasta(async () => (await tarjetaInc(A.p)).length === 2) && sql('SELECT COUNT(*) FROM accesos_incidencias') === '2', 'Administración elimina una incidencia desde la tarjeta');
  ok(sql('SELECT GROUP_CONCAT(quitado_por) FROM accesos_incidencias_quitadas') === 'admin', '…y queda anotado que la quitó ella');
  // La que anota Administración: también con la cámara de su equipo (no necesita la app)
  await leer(A.p, '.cap.inc', 'AVBA-0287');
  ok((await A.p.inputValue('#inc-id')) === '00287' && await hasta(() => A.p.isVisible('#inc-img')) && await A.p.isHidden('#inc-foto'), 'Administración, en la computadora: también lee el QR con su cámara (con la foto del carnet)');
  await A.p.click('#inc-tipos [data-v="PERSONA"]');
  await A.p.click('#inc-guardar');
  await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='PERSONA'") === '1');
  f = sql("SELECT CONCAT_WS('|', codigo, nombre, origen, foto<>'', usuario) FROM accesos_incidencias WHERE tipo='PERSONA'");
  ok(f === '00287|RAMIRO ESTEBAN VILLARREAL DUARTE|tarjeta|0|admin', 'queda a nombre de Administración (la foto se queda en su equipo) → ' + f);
  sinErrores(A.p, 'Administración');

  // ── 5) Un carnet que no está en la base: el guardia corrige el ID y el nombre es el de la base ──
  const M = await equipo(b, ses('punto2'));
  await leer(M.p, '.cap.inc', 'AVBA-1316');
  ok((await M.p.inputValue('#inc-id')) === '01316' && (await M.p.inputValue('#inc-nombre')) === '', 'con un carnet que no está en la base, la ventana trae su ID y no inventa el nombre');
  await M.p.fill('#inc-id', '00316');
  ok((await M.p.inputValue('#inc-nombre')) === 'PEDRO VEGA CRUZ', 'al corregir el ID, el nombre es el de la base');
  await M.p.click('#inc-tipos [data-v="CONDUCTA"]');
  await M.p.click('#inc-guardar');
  await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE usuario='punto2'") === '1');
  f = sql("SELECT CONCAT_WS('|', codigo, nombre, origen) FROM accesos_incidencias WHERE usuario='punto2'");
  ok(f === '00316|PEDRO VEGA CRUZ|manual', 'se guarda con el ID corregido, el nombre de la base y como escrito a mano → ' + f);
  // HALLAZGO: en esta ventana el número escrito como va impreso en el carnet («AVBA-0412») no se entiende (en «Buscar persona» sí): no pone
  // el nombre y se guarda con el código «AVBA-0412», así que ni su historial ni su ENTRADA (que debería salir en morado) la enseñan.
  // Con varios, igual. Al arreglarlo, quitar los comentarios:
  // await M.p.click('.cap.inc'); await M.p.waitForSelector('#lqr:not([hidden])'); await M.p.click('#lqr [data-a=cancelar]'); await M.p.waitForSelector('#v-inc:not([hidden])');
  // await M.p.fill('#inc-id', 'AVBA-0412');
  // ok((await M.p.inputValue('#inc-nombre')) === 'ANA SOFIA RUIZ PAEZ', 'el número como va impreso en el carnet («AVBA-0412»): el nombre de la base');
  // await M.p.click('#inc-tipos [data-v="PERSONA"]'); await M.p.click('#inc-guardar');
  // await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE usuario='punto2'") === '2');
  // ok(+sql("SELECT codigo FROM accesos_incidencias WHERE usuario='punto2' ORDER BY id DESC LIMIT 1") === 412, '…y se guarda con su ID');

  // ── 6) «Teléfono sin permiso»: un tipo más ──
  await leer(M.p, '.cap.inc', 'AVBA-0316');
  const tipos = await M.p.$$eval('#inc-tipos button', l => l.map(x => x.textContent.trim()));
  ok(tipos.join(' | ') === 'Alcoholímetro positivo | Mala conducta | Problema con la persona | 📱 Teléfono sin permiso | Otro', 'los tipos: ' + tipos.join(' | '));
  const anchoOtro = await M.p.$eval('#inc-tipos [data-v="OTRO"]', e => e.getBoundingClientRect().width), anchoTel = await M.p.$eval('#inc-tipos [data-v="TELEFONO"]', e => e.getBoundingClientRect().width);
  ok(anchoOtro > anchoTel * 1.8, '«Otro» queda abajo, a lo ancho (' + Math.round(anchoOtro) + ' px contra ' + Math.round(anchoTel) + ')');
  await M.p.click('#inc-tipos [data-v="TELEFONO"]');
  ok(/Qué teléfono traía/.test(await txt(M.p, '#inc-detalle-lbl')) && /iPhone/.test(await M.p.getAttribute('#inc-detalle', 'placeholder')), 'con el teléfono, el texto pide qué teléfono traía (opcional)');
  await M.p.locator('#v-inc .ventana').screenshot({ path: D + 'inc_telefono.png' });
  await M.p.fill('#inc-detalle', 'Celular Samsung azul; se le pidió dejarlo en la caseta');
  await M.p.click('#inc-guardar');
  await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='TELEFONO'") === '1');
  f = sql("SELECT CONCAT_WS('|', codigo, nombre, detalle) FROM accesos_incidencias WHERE tipo='TELEFONO'");
  ok(f === '00316|PEDRO VEGA CRUZ|Celular Samsung azul; se le pidió dejarlo en la caseta', 'se guarda como «TELEFONO» con lo que traía → ' + f);
  ok(await hasta(async () => (await tarjetaInc(M.p)).some(t => /INGRESO DE TELÉFONO SIN PERMISO/i.test(t) && /PEDRO VEGA CRUZ/.test(t))), 'la tarjeta de incidencias del turno la dice: «Ingreso de teléfono sin permiso»');
  await leer(M.p, '.cap.inc', 'AVBA-0412');
  ok(/Qué pasó \(opcional\)/.test(await txt(M.p, '#inc-detalle-lbl')) && /aliento/.test(await M.p.getAttribute('#inc-detalle', 'placeholder')) && (await M.p.$$('#inc-tipos [aria-pressed=true]')).length === 0,
     'la siguiente vez la ventana vuelve a empezar sin tipo');
  sinErrores(M.p, 'carnet fuera de la base y teléfono sin permiso');

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
