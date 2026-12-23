// Botón OBSERVACIÓN de la caseta (independiente de la entrada y la salida), con la app simulada, contra la API real local.
// Las observaciones son INFORMATIVAS y PERMANENTES: lo que se le pidió quitarse a alguien (cadena, reloj…) sale en grande
// cada vez que esa persona pasa su credencial, en todos los teléfonos (entrada y salida, con los botones y en la lectura
// continua), para que todos sepan quién podría volver a ponérselo; no se «revisa» ni se cierra. También: el pitido al
// leer cada credencial, los permisos con la foto del permiso y la del equipo, sin señal (se sube desde el inicio de
// sesión), sin la app, lo que ve Administración (con «En planta»), la misma observación a varios IDs a la vez (calzado con
// casquillo metálico) y el equipo fijo de modo E sin el botón.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
// La foto de un pase (inventada): cada prueba hace la suya, para correr sola o junto con otras
execSync(`python3 -c "from PIL import Image; Image.new('RGB', (900, 600), (230, 200, 60)).save('${D}pase_prueba.jpg', 'JPEG')"`);
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
/** El turno que va corriendo por el reloj de la planta: día de 05:30 a 17:30, noche de 17:30 a 05:30 */
const turnoEnCurso = () => {
  const h = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Mexico_City', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  return h >= '05:30' && h < '17:30' ? 'D' : 'N';
};

// La app simulada: lectura de una credencial (botones) y lectura continua (equipo fijo). nueva: la versión que pita sola
// al leer y pinta la observación en su recuadro (disponible: pitido, observaciones). El pitido de la página (Web Audio)
// se cuenta en __pitidos (la frecuencia de cada tono).
function app(nueva) {
  window.__ev = {}; window.__mostrados = []; window.__continuo = []; window.__opciones = []; window.__lecturas = []; window.__detener = 0;
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  const L = {
    disponible: () => Promise.resolve(Object.assign({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, version: 999 },
                                                    nueva ? { pitido: true, observaciones: true } : {})),
    base: () => Promise.resolve({ cambiada: true }),
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    detener: () => { window.__detener++; setTimeout(() => window.__emitir('cerrado', {}), 300); return Promise.resolve(); },
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
    leer: o => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
    continuo: o => { window.__continuo.push(o); return Promise.resolve({ iniciado: true }); },
    abrir: () => Promise.resolve({})
  };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: L } };
}
function audioFalso() {
  window.__pitidos = [];
  window.AudioContext = function () {
    this.state = 'running'; this.currentTime = 0; this.destination = {};
    this.resume = () => Promise.resolve();
    this.createOscillator = () => { const o = { type: '', frequency: { value: 0 }, connect() {}, start() { window.__pitidos.push(o.frequency.value); }, stop() {} }; return o; };
    this.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
  };
}
async function telefono(b, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  await ctx.addInitScript(audioFalso);
  if (op.app !== false) await ctx.addInitScript(app, !!op.nueva);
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
const pitidos = p => p.evaluate(() => window.__pitidos.splice(0));                 // los tonos desde la última vez
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const obsDe = cod => sql(`SELECT CONCAT_WS('|', uid, articulos, usuario, nombre, comentario) FROM accesos_observaciones WHERE codigo = '${cod}' ORDER BY id`);
const registros = (cod, tipo) => sql(`SELECT COUNT(*) FROM accesos_registros WHERE TRIM(LEADING '0' FROM codigo) = '${cod}'` + (tipo ? ` AND tipo = '${tipo}'` : ''));

(async () => {
  // Los guardias de prueba (punto1…4) son del turno de día (sembrar-cuentas.sql) y lo que anota un guardia cuenta en SU turno, pero
  // la tarjeta «Observaciones del turno» enseña el turno que va corriendo por el reloj: de noche, lo de un guardia de día ya no sale
  // ahí. Se ponen en el turno en curso, como los guardias de verdad, para que la prueba pase a cualquier hora.
  const TURNO = turnoEnCurso();
  sql(`UPDATE usuarios SET turno = '${TURNO}' WHERE usuario IN ('punto1', 'punto2', 'punto3', 'punto4')`);
  console.log('(los guardias de prueba van en el turno ' + (TURNO === 'D' ? 'de día' : 'de noche') + ', el que va corriendo)');
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Ana Sofia Ruiz Paez', empresa: 'Andamios del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00316', nombre: 'Pedro Vega Cruz' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00230', nombre: 'Lucia Mendez Rios' });
  // Una observación de hace 3 días: las observaciones son permanentes (la tabla se crea con la primera consulta)
  await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: ['obs-ninguna-0000001'] });
  sql(`INSERT INTO accesos_observaciones (uid, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, clave, nombre, articulos, comentario, usuario, usuario_nombre)
       VALUES ('obs-vieja-000000001', '${dia(-3)}', '${dia(-3)} 06:40:00', '${dia(-3)} 06:40:00', '${dia(-3)}', 'D', 'ACCESO', '00316', '316', 'PEDRO VEGA CRUZ', 'RELOJ', 'Reloj dorado', 'punto3', 'CASETA PUNTO 3')`);
  const b = await chromium.launch();

  // ══ 1) El guardia (app anterior: la página pita): OBSERVACIÓN con la credencial leída ══
  const K = await telefono(b, ses('punto1'));
  let p = K.p;
  ok(await p.isVisible('.cap.obs') && /OBSERVACIÓN/.test(await texto(p, '.cap.obs')) && /todos los guardias lo verán/.test(await texto(p, '.cap.obs')),
     'el guardia tiene el botón OBSERVACIÓN, aparte de ENTRADA, SALIDA e INCIDENCIA');
  await p.screenshot({ path: D + 'obs_botones.png' });
  await leerCon(p, '.cap.obs', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', nombreConId: true });
  ok((await p.evaluate(() => window.__opciones[0] && window.__opciones[0].titulo)) === 'OBSERVACIÓN · ACCESO', 'el botón abre el lector con el título «OBSERVACIÓN · ACCESO»');
  ok(JSON.stringify(await pitidos(p)) === '[1650]', 'al leer la credencial, un pitido (la app anterior no pita: pita la página)');
  ok(await p.isVisible('#v-obs') && (await p.inputValue('#obs-id')) === '00287' && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(p, '#obs-quien')) && /Montajes del Golfo/i.test(await texto(p, '#obs-quien')),
     'se abre la ventana de la observación con su ID, nombre y empresa de la base');
  const chips = await p.$$eval('#obs-tipos button', l => l.map(x => ({ t: x.textContent, svg: !!x.querySelector('svg') })));
  ok(chips.map(x => x.t).join('|') === 'Cadena o collar|Pulsera|Reloj|Anillo|Aretes o piercing|Calzado con casquillo metálico|Otro' && chips.every(x => x.svg), '«¿Qué trae?» con las opciones de la regla, cada una con su icono');
  await p.click('#obs-guardar'); await p.waitForTimeout(200);
  ok(/Marca qué trae o escribe la observación/.test(await texto(p, '#obs-err')), 'sin marcar nada ni escribir: no se guarda');
  await p.click('#obs-tipos button[data-v="OTRO"]'); await p.click('#obs-guardar'); await p.waitForTimeout(200);
  ok(/marcaste «Otro»/.test(await texto(p, '#obs-err')), '«Otro» sin escribir qué es: no se guarda');
  await p.click('#obs-tipos button[data-v="OTRO"]');
  await p.click('#obs-tipos button[data-v="CADENA"]'); await p.click('#obs-tipos button[data-v="RELOJ"]');
  await p.fill('#obs-comentario', 'Se le pidió guardarlos en su mochila');
  await p.screenshot({ path: D + 'obs_ventana.png' });
  await p.click('#obs-guardar'); await p.waitForTimeout(400);
  ok(/OBSERVACIÓN GUARDADA/.test(await texto(p, '#hecho')) && /Cadena o collar · Reloj/.test(await texto(p, '#hecho')) && /Todos los guardias la verán/.test(await texto(p, '#hecho')),
     'confirmación: «OBSERVACIÓN GUARDADA · Cadena o collar · Reloj · Todos los guardias la verán…»');
  await p.waitForTimeout(2800);
  const o287 = obsDe('00287').split('|');
  ok(o287[1] === 'CADENA,RELOJ' && o287[2] === 'punto1' && o287[3] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && o287[4] === 'Se le pidió guardarlos en su mochila', 'llegó al servidor: ' + o287.slice(1).join(' | '));
  ok(registros('287') === '0', 'no es una entrada ni una salida');
  ok(await p.isVisible('#tarjeta-obs') && /Observaciones del turno 1/.test(await texto(p, '#tit-obs')) && /CADENA O COLLAR · RELOJ/.test(await texto(p, '#lista-obs'))
     && !/revisar/i.test(await texto(p, '#lista-obs')), 'la tarjeta «Observaciones del turno» la tiene (sin nada que «revisar»)');
  const ult = await texto(p, '#tarjeta-ultima');
  ok(/OBSERVACIÓN/.test(ult) && /Cadena o collar/.test(ult) && /Reloj/.test(ult) && /«Se le pidió guardarlos en su mochila»/.test(ult) && /Anotada hoy \d\d:\d\d · PUNTO1/.test(ult),
     '«Última credencial leída» la muestra en su recuadro: ' + ult.slice(0, 160));
  // A la ENTRADA: la confirmación la muestra en grande, con dos tonos (hay algo que ver)
  await leerCon(p, '.cap.ent', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  let caja = await p.$eval('#hecho', e => { const c = e.querySelector('.obs-caja'); return c ? { txt: c.innerText.replace(/\s+/g, ' '), iconos: c.querySelectorAll('.art svg').length } : null; });
  ok(/ENTRADA REGISTRADA/.test(await texto(p, '#hecho')) && caja && /OBSERVACIÓN/.test(caja.txt) && /Cadena o collar/.test(caja.txt) && /Reloj/.test(caja.txt)
     && /«Se le pidió guardarlos en su mochila»/.test(caja.txt) && caja.iconos === 2, 'a la ENTRADA, la observación en grande con sus iconos: ' + (caja && caja.txt));
  ok(JSON.stringify(await pitidos(p)) === '[1100,740]', 'y dos tonos: hay algo que ver');
  await p.screenshot({ path: D + 'obs_entrada.png' });
  await p.waitForTimeout(3800);
  ok(await p.isVisible('#hecho'), 'con una observación la confirmación se queda más tiempo…');
  await p.waitForTimeout(1500);
  ok(await p.isHidden('#hecho') && registros('287', 'entrada') === '1', '…y luego se quita; la entrada se registró como siempre');
  // A la SALIDA también (no se pregunta nada: es informativa)
  await leerCon(p, '.cap.sal', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  ok(/SALIDA REGISTRADA/.test(await texto(p, '#hecho')) && !!(await p.$('#hecho .obs-caja')) && !(await p.$('#v-rev')), 'a la SALIDA también se ve (y no se pregunta «¿cumplió?»)');
  await p.click('#hecho'); await p.waitForTimeout(200);
  ok(await p.isHidden('#hecho'), 'tocarla la quita antes');
  await pitidos(p);
  // Sin credencial que se lea: cerrar el lector abre la ventana para escribir el ID
  await p.click('.cap.obs'); await p.waitForTimeout(700);
  ok(await p.isVisible('#v-obs') && (await p.inputValue('#obs-id')) === '', 'si el lector se cierra sin leer, se puede escribir el ID');
  await p.click('#obs-cancelar'); await p.waitForTimeout(200);

  // ── Permiso con las dos fotos: la del permiso (pase) y la del equipo ──
  await leerCon(p, '.cap.ent', { codigo: '00230', nombre: 'LUCIA MENDEZ RIOS' });
  ok(JSON.stringify(await pitidos(p)) === '[1650]', 'alguien sin nada que ver: un solo pitido');
  await p.click('#hecho'); await p.waitForTimeout(200);
  await p.click('#btn-permiso'); await p.waitForTimeout(300);
  ok(await p.isVisible('#perm-foto-btn') && await p.isVisible('#perm-equipo-btn') && /Foto del permiso/.test(await texto(p, '#perm-foto-btn')) && /Foto del equipo/.test(await texto(p, '#perm-equipo-btn')),
     'la ventana del permiso pide dos fotos: la del permiso y la del equipo');
  await p.click('#perm-tipos [data-v=COMPUTADORA]');
  await p.fill('#perm-detalle', 'Laptop Lenovo gris');
  await p.click('#perm-guardar'); await p.waitForTimeout(200);
  ok(/Toma la foto del permiso/.test(await texto(p, '#perm-err')), 'sin la foto del permiso: la pide');
  await p.setInputFiles('#perm-archivo', D + 'pase_prueba.jpg'); await p.waitForTimeout(700);
  await p.click('#perm-guardar'); await p.waitForTimeout(200);
  ok(/Toma la foto del equipo/.test(await texto(p, '#perm-err')), 'sin la foto del equipo: también la pide');
  await p.setInputFiles('#perm-archivo-equipo', D + 'pase_prueba.jpg'); await p.waitForTimeout(1500);
  ok((await p.$$eval('#v-perm img.prev', l => l.filter(i => !i.hidden && i.naturalWidth > 0).length)) === 2, 'se ven las dos fotos antes de guardar');
  await p.screenshot({ path: D + 'obs_permiso_fotos.png' });
  await p.click('#perm-guardar'); await p.waitForTimeout(2500);
  const idPerm = sql("SELECT id FROM personal_permisos WHERE clave='230' ORDER BY id DESC LIMIT 1");
  ok(!!idPerm && sql(`SELECT CONCAT(p.foto<>'','|',f.clase,'|',f.foto<>'') FROM personal_permisos p JOIN personal_permisos_fotos f ON f.permiso_id = p.id WHERE p.id=${idPerm}`) === '1|E|1',
     'el permiso llegó al servidor con las dos fotos');
  ok((await p.$$eval('#tarjeta-ultima .pmc .fotos img', l => l.length)) === 2, '«Última credencial leída» muestra las dos fotos del permiso');
  // La siguiente vez que pasa: el permiso con la foto del EQUIPO, en grande
  await leerCon(p, '.cap.sal', { codigo: '00230', nombre: 'LUCIA MENDEZ RIOS' });
  await p.waitForTimeout(400);
  const pm = await p.$eval('#hecho', e => { const x = e.querySelector('.pm2'); if (!x) return null; const i = x.querySelector('.ft img'), r = i ? i.getBoundingClientRect() : { width: 0 };
    return { clase: x.dataset.permiso, txt: x.innerText.replace(/\s+/g, ' '), img: !!i, ancho: Math.round(r.width) }; });
  ok(pm && pm.clase === 'COMPUTADORA' && /PERMISO DE COMPUTADORA/.test(pm.txt) && /Laptop Lenovo gris/.test(pm.txt) && pm.img && pm.ancho >= 96,
     'en la confirmación, el permiso con la foto del equipo en grande y lo que dice: ' + JSON.stringify(pm));
  await p.screenshot({ path: D + 'obs_permiso_hecho.png' });
  ok(!p.errores.length, 'sin errores de JavaScript (punto1)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await K.ctx.close();

  // ══ 2) Otro teléfono de la caseta: la ve en cada lectura; también la de hace 3 días ══
  const Q = await telefono(b, ses('punto2'));
  const q = Q.p;
  ok(/Anotó CASETA PUNTO 1/.test(await texto(q, '#lista-obs')), 'la tarjeta del turno tiene también la del otro guardia');
  await leerCon(q, '.cap.ent', { codigo: '00316', nombre: 'PEDRO VEGA CRUZ' });
  caja = await q.$eval('#hecho', e => { const c = e.querySelector('.obs-caja'); return c ? c.innerText.replace(/\s+/g, ' ') : ''; });
  ok(/Reloj/.test(caja) && /«Reloj dorado»/.test(caja) && /Anotada el .*\d\d\/\d\d/.test(caja) && /CASETA PUNTO 3/.test(caja), 'la observación de hace 3 días sigue saliendo (es permanente): ' + caja);
  await q.click('#hecho'); await q.waitForTimeout(200);
  await pitidos(q);
  // Equipo fijo (app anterior): la observación va arriba, en renglones, con el panel en amarillo y más tiempo
  await q.click('#btn-carril-sal'); await q.waitForTimeout(3500);
  await continua(q, '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'); await q.waitForTimeout(1800);
  let m = await ultimo(q);
  ok(m && m.titulo === 'SALIDA REGISTRADA' && m.color === 'amarillo' && m.segundos === 6 && m.sonido === 'aviso' && /^⚠ OBSERVACIÓN: 📿 ⌚ Cadena o collar · Reloj$/.test(m.lineas[0])
     && m.lineas[1] === '«Se le pidió guardarlos en su mochila»' && !m.obsTexto, 'lectura continua (app anterior): ' + (m && m.lineas.slice(0, 2).join(' | ')));
  ok((await q.evaluate(() => window.__detener)) === 0 && (await q.evaluate(() => window.__continuo.length)) === 1, 'la cámara sigue leyendo (no se detiene)');
  ok(JSON.stringify(await pitidos(q)) === '[]', 'en la lectura continua la página no pita (pita la app)');
  ok(!q.errores.length, 'sin errores de JavaScript (punto2)' + (q.errores.length ? ': ' + q.errores.join(' | ') : ''));
  await Q.ctx.close();

  // ══ 3) La app nueva: pita sola y pinta la observación en su recuadro ══
  const N = await telefono(b, ses('punto3'), { nueva: true });
  const n3 = N.p;
  await leerCon(n3, '.cap.ent', { codigo: '00230', nombre: 'LUCIA MENDEZ RIOS' });
  ok(JSON.stringify(await pitidos(n3)) === '[]', 'con la app nueva, la página no pita (ya pitó la app)…');
  await n3.click('#hecho'); await n3.waitForTimeout(200);
  await leerCon(n3, '.cap.ent', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
  ok(JSON.stringify(await pitidos(n3)) === '[1100,740]', '…salvo los dos tonos de «hay algo que ver»');
  await n3.click('#hecho'); await n3.waitForTimeout(200);
  await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: 'obs-ana-00000000001', codigo: '00412', articulos: 'PULSERA,ANILLO', comentario: 'Pulsera de plata', capturado: hoy + ' 08:00:00' });
  await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '412', tipos: ['CELULAR'], detalle: 'Celular Samsung A54' });
  await n3.click('#btn-carril-ent'); await n3.waitForTimeout(3500);
  await n3.reload(); await n3.waitForTimeout(4500);         // (llegan con la consulta de cada minuto; aquí, al recargar)
  await continua(n3, '00316', 'PEDRO VEGA CRUZ'); await n3.waitForTimeout(1500);
  m = await ultimo(n3);
  ok(m && m.titulo === 'ENTRADA REGISTRADA' && m.obsTexto === 'RELOJ' && m.segundos === 6, 'lectura continua (app nueva): la observación de hace 3 días también');
  await continua(n3, '00412', 'ANA SOFIA RUIZ PAEZ'); await n3.waitForTimeout(1800);
  m = await ultimo(n3);
  ok(m && m.titulo === 'ENTRADA REGISTRADA' && m.obsTitulo === '⚠ OBSERVACIÓN' && m.obsIconos === '📿 💍' && m.obsTexto === 'PULSERA · ANILLO'
     && /^«Pulsera de plata» · Anotada hoy 08:00 · CASETA PUNTO 2$/.test(m.obsDetalle) && !m.lineas.some(x => /OBSERVACIÓN/.test(x)),
     'la app nueva recibe la observación para su recuadro: ' + (m && [m.obsIconos, m.obsTexto, m.obsDetalle].join(' | ')));
  ok(m && m.color === 'verde' && m.sonido === 'aviso' && m.segundos === 6 && m.grande === '📱' && m.grandeTexto === 'CELULAR',
     'el panel queda verde (el recuadro va en ámbar), con su permiso en grande, otro tono y 6 segundos');
  await continua(n3, '00230', 'LUCIA MENDEZ RIOS'); await n3.waitForTimeout(1500);
  m = await ultimo(n3);
  ok(m && (m.titulo === 'ENTRADA REGISTRADA' || m.titulo === 'ENTRADA YA REGISTRADA') && !m.obsTexto, 'quien no tiene observación: sin recuadro');
  ok(!n3.errores.length, 'sin errores de JavaScript (app nueva)' + (n3.errores.length ? ': ' + n3.errores.join(' | ') : ''));
  await N.ctx.close();

  // ══ 4) Sin señal: la observación espera en el teléfono y se sube sola (desde el inicio de sesión) ══
  const S = await telefono(b, ses('punto4'));
  const s = S.p;
  await S.ctx.route('**/api/index.php**', r => r.abort('internetdisconnected'));
  await leerCon(s, '.cap.obs', { codigo: '00777', nombre: 'TEODORO SAUCEDO IBARRA', nombreConId: true });
  ok(/no está en la base/.test(await texto(s, '#obs-quien')), 'un ID que no está en la base: lo dice');
  await s.click('#obs-tipos button[data-v="ARETES"]'); await s.click('#obs-guardar'); await s.waitForTimeout(1500);
  ok(/Por enviar/.test(await texto(s, '#lista-obs')) && obsDe('00777') === '', 'sin señal: «Por enviar» y todavía no llega');
  await s.click('#hecho').catch(() => {});
  await leerCon(s, '.cap.ent', { codigo: '00777', nombre: 'TEODORO SAUCEDO IBARRA' });
  ok(/Aretes o piercing/.test(await texto(s, '#hecho')) && /por enviar/.test(await texto(s, '#hecho')), 'aun sin señal, al leerlo se ve la observación (está en el teléfono)');
  await s.click('#hecho'); await s.waitForTimeout(200);
  await s.click('#atras'); await s.waitForTimeout(1500);
  ok(/login\.html/.test(s.url()), 'el guardia sale con todo pendiente');
  await S.ctx.unroute('**/api/index.php**');
  await s.evaluate(() => window.dispatchEvent(new Event('online'))); await s.waitForTimeout(4500);
  const o777 = obsDe('00777').split('|');
  ok(o777[1] === 'ARETES' && o777[2] === 'punto4' && o777[3] === '' && registros('777', 'entrada') === '1', 'con señal, desde el inicio de sesión se suben la observación y la entrada (a nombre de punto4)');
  ok(!s.errores.length, 'sin errores de JavaScript (sin señal)' + (s.errores.length ? ': ' + s.errores.join(' | ') : ''));
  await S.ctx.close();

  // ══ 5) Sin la app (navegador): se escribe el ID ══
  const W = await telefono(b, ses('punto4'), { app: false });
  const w = W.p;
  await w.click('.cap.obs'); await w.waitForTimeout(400);
  ok(await w.isVisible('#v-obs') && (await w.inputValue('#obs-id')) === '', 'sin la app, el botón abre la ventana para escribir el ID');
  await w.fill('#obs-id', '287'); await w.waitForTimeout(200);
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(w, '#obs-quien')) && /Ya tiene una observación: Cadena o collar · Reloj \(hoy \d\d:\d\d\)\. Puedes agregar otra\./.test(await texto(w, '#obs-previas')),
     'al escribirlo sale su nombre y la que ya tiene: ' + await texto(w, '#obs-previas'));
  await w.fill('#obs-comentario', 'Trae un gafete de otra empresa'); await w.click('#obs-guardar'); await w.waitForTimeout(2500);
  ok(sql("SELECT CONCAT_WS('|', codigo, articulos, comentario, origen) FROM accesos_observaciones WHERE clave='287' ORDER BY id DESC LIMIT 1") === '00287||Trae un gafete de otra empresa|manual',
     'sólo con el comentario también se guarda (origen manual; el ID escrito «287» queda como en la base, 00287)');
  ok(!w.errores.length, 'sin errores de JavaScript (sin la app)' + (w.errores.length ? ': ' + w.errores.join(' | ') : ''));
  await W.ctx.close();

  // ══ 6) Administración ══
  const A = await telefono(b, ses('admin'), { app: false, escritorio: true });
  const a = A.p;
  ok(await a.isVisible('#tarjeta-obs') && /CADENA O COLLAR · RELOJ/.test(await texto(a, '#lista-obs')) && /Anotó CASETA PUNTO 1/.test(await texto(a, '#lista-obs')),
     'Administración ve las observaciones del turno');
  ok(/TEODORO SAUCEDO IBARRA \(leído por la cámara\)/.test(await a.locator('#lista-obs li', { hasText: '00777' }).innerText()), 'de quien no está en la base, lo leído con su nota «(leído por la cámara)»');
  await a.screenshot({ path: D + 'obs_admin.png', fullPage: true });
  // Quitar una (sólo si se anotó por error)
  const antes = +sql("SELECT COUNT(*) FROM accesos_observaciones");
  await a.locator('#lista-obs li', { hasText: 'gafete' }).locator('[data-borrar-obs]').click(); await a.waitForTimeout(1500);
  ok(+sql("SELECT COUNT(*) FROM accesos_observaciones") === antes - 1, 'Administración puede quitar una anotada por error');
  // En planta: quién está dentro con observación
  await a.click('#f-planta'); await a.waitForTimeout(1800);
  const fila316 = (await a.locator('#lista li', { hasText: '00316' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok(/⚠ Observación: Reloj/.test(fila316), '«En planta» marca a quien tiene observación: ' + fila316.slice(0, 120));
  await a.fill('#planta-buscar', '287'); await a.press('#planta-buscar', 'Enter'); await a.waitForTimeout(1500);
  ok(await a.isVisible('#per-obs') && /Observaciones \(1\)/.test(await texto(a, '#per-obs')) && /CADENA O COLLAR · RELOJ/.test(await texto(a, '#per-obs')) && /Anotó: CASETA PUNTO 1/.test(await texto(a, '#per-obs')),
     'en el historial de la persona: sus observaciones');
  await a.screenshot({ path: D + 'obs_persona.png' });

  // ── Lo mismo a VARIAS personas (p. ej. una lista de IDs con calzado de casquillo): una observación a cada una ──
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00519', nombre: 'Hector Ulises Bravo Lara', empresa: 'Montajes del Golfo' });
  await a.reload(); await a.waitForTimeout(3000);
  await a.click('.cap.obs'); await a.waitForTimeout(500);
  ok(await a.isVisible('#v-obs') && await a.isVisible('#obs-varios') && /separados por coma o espacio/.test(await texto(a, '#obs-varios')),
     'al escribir el ID, la ventana dice que se puede anotar lo mismo a varias personas');
  await a.fill('#obs-id', '412, 519 00412; 777 0'); await a.waitForTimeout(300);
  const quien = await texto(a, '#obs-quien');
  ok(/^3 personas · se anota una observación a cada una/.test(quien) && /00412 ANA SOFIA RUIZ PAEZ · ANDAMIOS DEL NORTE · ya tiene una observación/.test(quien)
     && /00519 HECTOR ULISES BRAVO LARA · MONTAJES DEL GOLFO/.test(quien) && /777 ⚠ no está en la base del personal · ya tiene una observación/.test(quien) && await a.isHidden('#obs-previas'),
     'varios IDs: cada persona en su renglón, sin repetir (00412 = 412) y sin el «0»: ' + quien);
  await a.click('#obs-tipos button[data-v="CASQUILLO"]');
  await a.screenshot({ path: D + 'obs_varios.png' });
  await a.click('#obs-guardar'); await a.waitForTimeout(700);
  ok(/^3 observaciones guardadas \(Calzado con casquillo metálico\): todos los guardias las verán/.test(await texto(a, '#toast')) && await a.isHidden('#v-obs'),
     'un solo aviso: «3 observaciones guardadas (Calzado con casquillo metálico)…»: ' + await texto(a, '#toast'));
  await a.waitForTimeout(3500);
  const casq = sql("SELECT GROUP_CONCAT(CONCAT_WS('|', codigo, articulos, origen, usuario, nombre) ORDER BY clave SEPARATOR ' ; ') FROM accesos_observaciones WHERE articulos = 'CASQUILLO'");
  ok(casq === '00412|CASQUILLO|manual|admin|ANA SOFIA RUIZ PAEZ ; 00519|CASQUILLO|manual|admin|HECTOR ULISES BRAVO LARA ; 777|CASQUILLO|manual|admin|',
     'llegaron las 3 al servidor, cada una con su ID (como en la base) y el nombre de la base: ' + casq);
  ok(/CALZADO CON CASQUILLO METÁLICO/.test(await texto(a, '#lista-obs')), 'la tarjeta «Observaciones del turno» las tiene');
  ok(!a.errores.length, 'sin errores de JavaScript (Administración)' + (a.errores.length ? ': ' + a.errores.join(' | ') : ''));
  await A.ctx.close();
  // En la caseta salen al leer la credencial: en la confirmación (con su icono) y en el panel de la app (la bota 🥾)
  const C = await telefono(b, ses('punto2'), { nueva: true });
  const c = C.p;
  await leerCon(c, '.cap.ent', { codigo: '00519', nombre: 'HECTOR ULISES BRAVO LARA' });
  caja = await c.$eval('#hecho', e => { const x = e.querySelector('.obs-caja'); return x ? { txt: x.innerText.replace(/\s+/g, ' '), iconos: x.querySelectorAll('.art svg').length } : null; });
  ok(caja && /Calzado con casquillo metálico/.test(caja.txt) && caja.iconos === 1 && /Anotada hoy \d\d:\d\d · ADMIN/.test(caja.txt),
     'a la ENTRADA: «Calzado con casquillo metálico» con su icono: ' + (caja && caja.txt));
  await c.click('#hecho'); await c.waitForTimeout(200);
  await c.click('#btn-carril-sal'); await c.waitForTimeout(3500);
  await continua(c, '00412', 'ANA SOFIA RUIZ PAEZ'); await c.waitForTimeout(1800);
  m = await ultimo(c);
  ok(m && m.obsTitulo === '⚠ OBSERVACIONES (2)' && /🥾/.test(m.obsIconos) && /CALZADO CON CASQUILLO METÁLICO/.test(m.obsTexto),
     'lectura continua (app nueva): la bota 🥾 en su recuadro: ' + (m && [m.obsTitulo, m.obsIconos, m.obsTexto.replace(/\n/g, ' / ')].join(' | ')));
  ok(!c.errores.length, 'sin errores de JavaScript (caseta, casquillo)' + (c.errores.length ? ': ' + c.errores.join(' | ') : ''));
  await C.ctx.close();

  // ══ 7) Equipo fijo de modo E: sin el botón ══
  const F = await telefono(b, ses('fijo.entrada', { modo: 'E', turno: '' }));
  ok(await F.p.isHidden('.cap.obs') && await F.p.isHidden('#btn-obs-ultima'), 'la cuenta de equipo fijo (sólo entradas) no tiene el botón OBSERVACIÓN');
  await F.ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
