// Credenciales temporales en la caseta (botones INGRESO TEMPORAL y SALIDA TEMPORAL), con la app simulada, contra la API real
// local. El ingreso lee la credencial temporal y después se toma la FOTO de la INE con la cámara del teléfono (de la INE no se
// lee ningún dato; la foto se queda en el teléfono); la salida lee sólo la credencial temporal. Los botones de ENTRADA y SALIDA
// (y la lectura continua) rechazan las credenciales temporales y las INE. También: sin la app, la tarjeta de la lista, En planta
// de Administración y lo que queda en la cola de un teléfono (se sube desde el inicio de sesión).
// Personas, números de credencial y datos de la INE inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
/** El turno que va corriendo por el reloj de la planta: día de 05:30 a 17:30, noche de 17:30 a 05:30 */
const turnoEnCurso = () => {
  const h = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Mexico_City', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  return h >= '05:30' && h < '17:30' ? 'D' : 'N';
};

function app() {
  window.__ev = {}; window.__mostrados = []; window.__continuo = []; window.__opciones = []; window.__lecturas = [];
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  const L = {
    disponible: () => Promise.resolve({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    base: () => Promise.resolve({ cambiada: true }),
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    detener: () => Promise.resolve(),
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
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  p.envios = []; p.on('request', r => { if (r.method() === 'POST') p.envios.push(r.postData() || ''); });
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2500);
  return { ctx, p };
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const lecturas = (p, l) => p.evaluate(l => { window.__lecturas.push(...l); }, l);
const tmpDe = cred => sql(`SELECT CONCAT_WS('|', tipo, credencial, nombre, identificacion, origen, usuario) FROM accesos_temporales WHERE credencial = '${cred}' ORDER BY id`);
/** «Tomar foto de la INE y registrar»: se abre la cámara del teléfono (aquí, el selector de archivos) y se le da la foto */
async function fotoIne(p, jpg) {
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }), p.click('#tmp-foto')]);
  await fc.setFiles({ name: 'ine.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await p.waitForTimeout(700);
}
/** Las fotos guardadas en el teléfono: tamaño de la foto | con miniatura */
const fotosDe = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => {
  const q = r.result.transaction('fotos').objectStore('fotos').getAll(); q.onsuccess = () => ok(q.result.map(f => (f.datos ? f.datos.byteLength : 0) + '|' + (f.mini ? 1 : 0))); }; }));
// Una INE inventada (para ver que los demás botones la rechazan): el reverso (zona de lectura mecánica) y el frente
const INE_REVERSO = 'IDMEX1234567897<<0747116375842\n8501019H3112315MEX<02<<12345<7\nPEREZ<LOPEZ<<JUAN<CARLOS<<<<<<';
const INE_FRENTE = 'INSTITUTO NACIONAL ELECTORAL\nMÉXICO\nCREDENCIAL PARA VOTAR\nNOMBRE\nSEXO M\nRUIZ\nPAEZ\nANA SOFIA\nDOMICILIO\nC PINO 12\n' +
                   'CLAVE DE ELECTOR RZPZAN90020322M300\nCURP RUPA900203MQTZZN05 AÑO DE REGISTRO 2010 01\nFECHA DE NACIMIENTO 03/02/1990 SECCIÓN 0412 VIGENCIA 2014 - 2024';

(async () => {
  // Los guardias de prueba (punto1…4) son del turno de día (sembrar-cuentas.sql) y lo que registra un guardia cuenta en SU turno,
  // pero la tarjeta «Credenciales temporales» enseña los movimientos del turno que va corriendo por el reloj: de noche, lo de un
  // guardia de día ya no sale ahí. Se ponen en el turno en curso, como los guardias de verdad, para que la prueba pase a cualquier hora.
  const TURNO = turnoEnCurso();
  sql(`UPDATE usuarios SET turno = '${TURNO}' WHERE usuario IN ('punto1', 'punto2', 'punto3', 'punto4')`);
  console.log('(los guardias de prueba van en el turno ' + (TURNO === 'D' ? 'de día' : 'de noche') + ', el que va corriendo)');
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00427', nombre: 'Rogelio Duran Saenz', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '04127', nombre: 'Lucia Mendez Rios', empresa: 'Montajes del Golfo' });
  const b = await chromium.launch();

  // ══ 1) INGRESO TEMPORAL: la credencial temporal y después la FOTO de la INE (no se lee nada de ella) ══
  const K = await telefono(b, ses('punto1'));
  let p = K.p;
  ok(await p.isVisible('.cap.tmpe') && await p.isVisible('.cap.tmps') && /INGRESO TEMPORAL/.test(await texto(p, '.cap.tmpe')) && /SALIDA TEMPORAL/.test(await texto(p, '.cap.tmps'))
     && /foto de su INE/.test(await texto(p, '.cap.tmpe')), 'el guardia tiene los botones INGRESO TEMPORAL y SALIDA TEMPORAL, aparte de ENTRADA y SALIDA');
  // Una foto cualquiera hace de la INE (inventada: un rectángulo)
  const JPG = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 860; c.height = 540; const x = c.getContext('2d');
    x.fillStyle = '#c8d6e5'; x.fillRect(0, 0, 860, 540); x.fillStyle = '#123'; x.font = '40px sans-serif'; x.fillText('INE DE PRUEBA', 60, 90);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64');
  await lecturas(p, [{ codigo: '0427', texto: 'ID: ATC-0427\nCOMEDOR GENERAL', ms: 500 }]);
  await p.click('.cap.tmpe'); await p.waitForTimeout(700);
  const op = await p.evaluate(() => window.__opciones);
  ok(op.length === 1 && /A.*T.*C/.test(op[0].patron) && op[0].orientacion === 'vertical' && op[0].foto === false && op[0].minDigitos === 3 && op[0].ids.length === 0
     && /^INGRESO TEMPORAL · 1 de 2/.test(op[0].titulo), 'el lector sólo lee la credencial temporal (con su patrón, sin la base del personal); la INE no pasa por él: ' + JSON.stringify(op.map(o => o.titulo)));
  ok(await p.isVisible('#v-tmp') && await p.inputValue('#tmp-cred') === 'ATC-0427' && await p.isVisible('#tmp-foto') && await p.isHidden('#tmp-guardar') && !(await p.$('#tmp-nombre')),
     'la ventana trae el número de la credencial y el botón «Tomar foto de la INE y registrar» (no hay nombre que escribir)');
  // Si cierra la cámara sin tomar la foto, no se registra nada y la ventana sigue abierta
  const [fc0] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }), p.click('#tmp-foto')]);
  await fc0.setFiles([]); await p.waitForTimeout(500);
  ok(await p.isVisible('#v-tmp') && await p.isHidden('#hecho') && !(await p.isDisabled('#tmp-foto')), 'cerró la cámara sin foto: no se registra y la ventana sigue');
  await fotoIne(p, JPG);
  const hecho = await texto(p, '#hecho');
  ok(await p.isHidden('#v-tmp') && /INGRESO TEMPORAL REGISTRADO/.test(hecho) && /ATC-0427/.test(hecho) && /Foto de la INE guardada sólo en este equipo/.test(hecho) && await p.isVisible('#hecho img.foto'),
     'con la foto se registra: confirmación grande con el número y la foto de la INE: ' + hecho.slice(0, 160));
  await p.waitForTimeout(2500);
  ok(tmpDe('ATC-0427') === 'E|ATC-0427||foto|tarjeta|punto1', 'al servidor llega sólo el número (sin nombre; identificación «foto»): ' + tmpDe('ATC-0427'));
  ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'no es una entrada con credencial de acceso (ATC-0427 nunca se confunde con el 00427)');
  ok(!p.envios.some(d => /ACCESO_TEMPORAL/.test(d) && /name="foto/.test(d)) && p.envios.some(d => /ACCESO_TEMPORAL/.test(d)), 'la foto de la INE no se manda al servidor');
  let fotos = await fotosDe(p);
  ok(fotos.length === 1 && +fotos[0].split('|')[0] > 1000 && fotos[0].endsWith('|1'), 'se queda en el teléfono, con su miniatura: ' + fotos.join(', '));
  let tarjeta = await texto(p, '#tarjeta-tmp');
  ok(await p.isVisible('#tarjeta-tmp') && /1 persona dentro con credencial temporal:\s*ATC-0427 · entró a las \d\d:\d\d/.test(tarjeta) && /INGRESO TEMPORAL/.test(tarjeta)
     && /ATC-0427 Foto de la INE en este equipo/.test(tarjeta) && /Registró: (PUNTO1|CASETA PUNTO 1)/.test(tarjeta),
     'la tarjeta «Credenciales temporales» dice quién está dentro y que la foto de su INE está en este equipo: ' + tarjeta.slice(0, 300));
  ok(await p.isVisible('#lista-tmp img[data-local-tmp]'), 'con la miniatura de la INE');
  await p.click('#lista-tmp img[data-local-tmp]'); await p.waitForTimeout(500);
  ok(await p.isVisible('#v-foto') && /INE · ingreso temporal · foto guardada sólo en este equipo/.test(await texto(p, '#foto-pie')), 'al tocarla se ve en grande: ' + await texto(p, '#foto-pie'));
  await p.click('#foto-cerrar'); await p.waitForTimeout(200);
  ok(/^0$/.test(await texto(p, '#totales .tot.e b')), 'no cuenta en las entradas del turno');

  // ══ 2) Los botones normales rechazan la credencial temporal y la INE ══
  await lecturas(p, [{ codigo: '04127', texto: 'ID: ATC -04127\nCOMEDOR GENERAL', ms: 500 }]);
  await p.click('.cap.ent'); await p.waitForTimeout(700);
  ok(/Es una CREDENCIAL TEMPORAL: usa los botones INGRESO TEMPORAL o SALIDA TEMPORAL/.test(await texto(p, '#toast')) && await p.isHidden('#hecho'),
     'ENTRADA con una credencial temporal (la raya leída como «1» dejaba 04127, el ID de otra persona): no se registra: ' + await texto(p, '#toast'));
  await lecturas(p, [{ codigo: '12345', texto: INE_FRENTE, ms: 500 }]);
  await p.click('.cap.sal'); await p.waitForTimeout(700);
  ok(/Es una INE/.test(await texto(p, '#toast')), 'SALIDA con el frente de una INE tampoco: ' + await texto(p, '#toast'));
  await p.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await lecturas(p, [{ codigo: '11637', texto: INE_REVERSO, ms: 500 }]);
  await p.click('.cap.ent'); await p.waitForTimeout(700);
  ok(/Es una INE/.test(await texto(p, '#toast')) && await p.isHidden('#hecho'), 'ENTRADA con el reverso de una INE tampoco: ' + await texto(p, '#toast'));
  await p.waitForTimeout(1500);
  ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'ninguna llegó al servidor como entrada o salida');
  // La credencial de acceso de alguien cuya empresa empieza con esas letras («ATC 2000») sí se registra
  await lecturas(p, [{ codigo: '00427', nombre: 'ROGELIO DURAN SAENZ', nombreConId: true, ms: 500,
                       texto: 'ID: 00427\nNOMBRE: ROGELIO DURAN SAENZ\nEMPRESA: ATC 2000 SA DE CV\nCARGO: AYUDANTE\nNSS: 12345678901\nCREDENCIAL DE ACCESO' }]);
  await p.click('.cap.ent'); await p.waitForTimeout(2500);
  ok(/ENTRADA REGISTRADA/.test(await texto(p, '#hecho')) && sql("SELECT CONCAT(tipo, '|', codigo) FROM accesos_registros") === 'entrada|00427',
     'la credencial de acceso con la empresa «ATC 2000 SA DE CV» se registra normal (no es una credencial temporal)');
  // La incidencia de quien trae credencial temporal: sin ID, y su nombre se escribe (de la INE no se lee nada)
  await lecturas(p, [{ codigo: '0427', texto: 'ID: ATC-0427', ms: 500 }]);
  await p.click('.cap.inc'); await p.waitForTimeout(700);
  ok(await p.isVisible('#v-inc') && await p.inputValue('#inc-nombre') === '' && await p.inputValue('#inc-id') === '' && /ATC-0427/.test(await p.inputValue('#inc-detalle'))
     && /escribe su nombre/.test(await texto(p, '#toast')), 'INCIDENCIA con la credencial temporal: abre la ventana sin ID y pide escribir su nombre: ' + await texto(p, '#toast'));
  await p.click('#inc-cancelar'); await p.waitForTimeout(200);

  // ══ 3) Otro teléfono: SALIDA TEMPORAL con sólo la credencial temporal ══
  const Q = await telefono(b, ses('punto2'));
  let q = Q.p;
  tarjeta = await texto(q, '#tarjeta-tmp');
  ok(/1 persona dentro con credencial temporal:\s*ATC-0427/.test(tarjeta) && /ATC-0427 Foto de la INE en el teléfono de (PUNTO1|CASETA PUNTO 1)/.test(tarjeta) && await q.isHidden('#lista-tmp img[data-local-tmp]'),
     'el otro teléfono ya sabe quién está dentro (su copia) y en qué teléfono está la foto de su INE: ' + tarjeta.slice(0, 300));
  await lecturas(q, [{ codigo: '0427', texto: 'ID: ATC-0427\nCOMEDOR GENERAL', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  const hs = await texto(q, '#hecho');
  ok(await q.isHidden('#v-tmp') && /SALIDA TEMPORAL REGISTRADA/.test(hs) && /ATC-0427/.test(hs) && /Entró a las \d\d:\d\d · \d+ min dentro/.test(hs)
     && (await q.evaluate(() => window.__opciones.length)) === 1, 'sin ventana ni INE: se registra al momento y dice cuándo entró: ' + hs.slice(0, 160));
  await q.waitForTimeout(2500);
  ok(tmpDe('ATC-0427') === 'E|ATC-0427||foto|tarjeta|punto1\nS|ATC-0427|||tarjeta|punto2', 'la salida llega: ' + tmpDe('ATC-0427').replace(/\n/g, ' / '));
  tarjeta = await texto(q, '#tarjeta-tmp');
  ok(/0 personas dentro con credencial temporal/.test(tarjeta) && /SALIDA TEMPORAL/.test(tarjeta) && /Entró a las \d\d:\d\d · \d+ min dentro/.test(tarjeta), 'ya nadie dentro: ' + tarjeta.slice(0, 220));

  // ══ 4) El lector se cerró sin leer: se escribe el número; sin número no se abre la cámara ══
  await lecturas(q, [{ cancelado: true }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(700);
  ok(await q.isVisible('#v-tmp') && await q.inputValue('#tmp-cred') === '' && await q.isVisible('#tmp-foto'), 'si el lector se cierra sin leer, la ventana pide el número');
  let abrioCamara = false; const alAbrir = () => { abrioCamara = true; };
  q.on('filechooser', alAbrir);
  await q.click('#tmp-foto'); await q.waitForTimeout(500);
  q.off('filechooser', alAbrir);
  ok(!abrioCamara && /Escribe el número de la credencial temporal/.test(await texto(q, '#tmp-err')), 'sin el número no abre la cámara: ' + await texto(q, '#tmp-err'));
  await q.fill('#tmp-cred', 'atc 0611');
  await fotoIne(q, JPG);
  ok(/INGRESO TEMPORAL REGISTRADO/.test(await texto(q, '#hecho')) && /ATC-0611/.test(await texto(q, '#hecho')), '«atc 0611» → ATC-0611, con la foto de la INE');
  await lecturas(q, [{ codigo: '0510', texto: 'ID: ATC-0510', ms: 500 }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(700);
  await fotoIne(q, JPG);
  // La misma credencial otra vez, sin su salida: lo avisa antes de la foto
  await lecturas(q, [{ codigo: '0510', texto: 'ID: ATC-0510', ms: 500 }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(700);
  ok(/⚠ ATC-0510 tiene un ingreso sin salida \(a las \d\d:\d\d\)\. Si ya salió, registra primero su SALIDA TEMPORAL/.test(await texto(q, '#tmp-aviso')),
     'la misma credencial sin salida: lo avisa: ' + await texto(q, '#tmp-aviso'));
  await q.click('#tmp-cancelar'); await q.waitForTimeout(2500);
  ok(tmpDe('ATC-0611') === 'E|ATC-0611||foto|manual|punto2' && tmpDe('ATC-0510') === 'E|ATC-0510||foto|tarjeta|punto2',
     'los dos ingresos llegan (el escrito, «manual»): ' + tmpDe('ATC-0611') + ' · ' + tmpDe('ATC-0510'));
  fotos = await fotosDe(q);
  ok(fotos.length === 2, 'las dos fotos de INE se quedan en este teléfono: ' + fotos.join(', '));

  // ══ 5) SALIDA TEMPORAL con la raya leída como «1» de más: si sólo una de las opciones está dentro, es ella ══
  await lecturas(q, [{ codigo: '05110', texto: 'ID: ATC-05110', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  ok(await q.isHidden('#v-tmp') && /SALIDA TEMPORAL REGISTRADA/.test(await texto(q, '#hecho')) && /ATC-0510/.test(await texto(q, '#hecho')), 'leída «05110»: es la ATC-0510, la única que está dentro');
  await lecturas(q, [{ codigo: '01999', texto: 'ID: ATC-01999', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  ok(await q.isVisible('#v-tmp') && await q.inputValue('#tmp-cred') === 'ATC-0999' && await q.isHidden('#tmp-foto') && await q.isVisible('#tmp-guardar')
     && /Revisa el número/.test(await texto(q, '#tmp-aviso')) && /no tiene ingreso registrado/.test(await texto(q, '#tmp-aviso')),
     'leída «01999» y nadie dentro con ese número: pide revisarlo en la ventana (la salida no pide foto): ' + await texto(q, '#tmp-aviso'));
  await q.click('#tmp-cancelar'); await q.waitForTimeout(2500);

  // ══ 5b) Credenciales de 3 dígitos («ATC-003»; otras traen 4, «ATC-0100»): se escriben como están impresas ══
  await lecturas(q, [{ codigo: '1003', texto: 'ID: ATC-1003\nInducción de Seguridad - Protocolo de Ingreso\nCOMEDOR GENERAL', ms: 500 }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(700);
  const opT = await q.evaluate(() => window.__opciones[window.__opciones.length - 1]);
  ok(opT.minDigitos === 3 && opT.maxDigitos === 5 && opT.zoomFijo === 1.8,
     'el lector de la credencial temporal acepta de 3 a 4 dígitos (y uno más por la raya) y lleva el zoom de foco fijo: ' + [opT.minDigitos, opT.maxDigitos, opT.zoomFijo].join(' · '));
  ok(await q.inputValue('#tmp-cred') === 'ATC-003' && /Revisa el número: la cámara pudo leer una raya de la impresora como un «1» \(también puede ser ATC-1003\)/.test(await texto(q, '#tmp-aviso')),
     'leída «1003» (la raya de la impresora como un «1»): propone ATC-003, como vienen impresas, y pide revisarlo: ' + await texto(q, '#tmp-aviso'));
  await fotoIne(q, JPG);
  await lecturas(q, [{ codigo: '3', manual: true, ms: 4000 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(600);
  const h3 = await texto(q, '#hecho');
  ok(/SALIDA TEMPORAL REGISTRADA/.test(h3) && /ATC-003/.test(h3) && /Entró a las \d\d:\d\d/.test(h3), 'su salida, escrita «3» en el lector, es la de la ATC-003: ' + h3.slice(0, 140));
  // Un ingreso que se quedó con la raya leída como «1» (ATC-1003): a la salida, leída limpia («003»), es la misma credencial
  await lecturas(q, [{ codigo: '1003', texto: 'ID: ATC-1003', ms: 500 }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(700);
  await q.fill('#tmp-cred', 'ATC-1003');
  await fotoIne(q, JPG);
  await lecturas(q, [{ codigo: '003', texto: 'ID: ATC-003\nCOMEDOR GENERAL', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(600);
  const h4 = await texto(q, '#hecho');
  ok(await q.isHidden('#v-tmp') && /SALIDA TEMPORAL REGISTRADA/.test(h4) && /ATC-1003/.test(h4) && /Entró a las/.test(h4),
     'leída «003» a la salida: es la ATC-1003 que está dentro (al entrar, la raya se leyó como «1»): ' + h4.slice(0, 140));
  await q.waitForTimeout(2500);
  ok(tmpDe('ATC-003') === 'E|ATC-003||foto|manual|punto2\nS|ATC-003|||manual|punto2', 'ATC-003: su ingreso y su salida: ' + tmpDe('ATC-003').replace(/\n/g, ' / '));
  ok(tmpDe('ATC-1003') === 'E|ATC-1003||foto|manual|punto2\nS|ATC-1003|||tarjeta|punto2'
     && /Se leyó ATC-003: es la ATC-1003/.test(sql("SELECT nota FROM accesos_temporales WHERE credencial = 'ATC-1003' AND tipo = 'S'")),
     'ATC-1003: su salida, con la nota de lo que se leyó: ' + tmpDe('ATC-1003').replace(/\n/g, ' / '));

  // ══ 6) Lectura continua (equipo fijo en la SALIDA): la credencial temporal y la INE no se registran ══
  await q.evaluate(() => localStorage.setItem('ca_accesos_carril', JSON.stringify('salida')));
  await q.reload(); await q.waitForTimeout(3000);
  await q.evaluate(() => window.__emitir('lectura', { codigo: '04127', nombre: '', texto: 'ID: ATC-04127\nCOMEDOR GENERAL', continuo: true, ms: 600 }));
  await q.waitForTimeout(800);
  const m = await q.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
  ok(m && m.titulo === 'CREDENCIAL TEMPORAL' && m.color === 'amarillo' && /SALIDA TEMPORAL/.test(m.lineas.join(' ')), 'lectura continua: «CREDENCIAL TEMPORAL», en amarillo, y no se registra');
  await q.evaluate(t => window.__emitir('lectura', { codigo: '11637', nombre: '', texto: t, continuo: true, ms: 600 }), INE_REVERSO);
  await q.waitForTimeout(800);
  const m2 = await q.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
  ok(m2 && m2.titulo === 'ES UNA INE' && m2.color === 'amarillo', 'una INE frente a la cámara: «ES UNA INE», y tampoco se registra');
  await q.waitForTimeout(1500);
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo LIKE '%4127' OR codigo LIKE '%11637'") === '0', 'nada en las entradas y salidas');

  // ══ 7) Sin la app: se escribe el número y se toma la foto de la INE ══
  const N = await telefono(b, ses('punto3'), { app: false });
  await N.p.click('.cap.tmpe'); await N.p.waitForTimeout(400);
  ok(await N.p.isVisible('#v-tmp') && await N.p.isVisible('#tmp-foto'), 'sin la app, INGRESO TEMPORAL abre la ventana: el número y la foto de la INE');
  await N.p.fill('#tmp-cred', 'atc 77');
  await fotoIne(N.p, JPG);
  await N.p.waitForTimeout(2000);
  ok(tmpDe('ATC-077') === 'E|ATC-077||foto|manual|punto3', '«atc 77» → ATC-077 (con menos de 3 dígitos se completa con ceros), escrito a mano: ' + tmpDe('ATC-077'));
  await N.p.click('.cap.tmps'); await N.p.waitForTimeout(400);
  ok(await N.p.isVisible('#v-tmp') && await N.p.isHidden('#tmp-foto') && await N.p.isVisible('#tmp-guardar'), 'sin la app, SALIDA TEMPORAL: sólo el número, sin foto');
  await N.p.click('#tmp-cancelar'); await N.p.waitForTimeout(200);

  // ══ 8) Administración: En planta los dice aparte y en qué teléfono está la foto de su INE ══
  const A = await telefono(b, ses('admin'), { escritorio: true, app: false });
  await A.p.click('#f-planta'); await A.p.waitForTimeout(1500);
  const pl = await texto(A.p, '#tarjeta-lista');
  ok(/y 2 con credencial temporal/.test(pl) && /Con credencial temporal · 2/.test(pl) && /ATC-0611\s*Credencial temporal/.test(pl) && /ATC-077\s*Credencial temporal/.test(pl) && !/ATC-0510/.test(pl)
     && /Registró: (PUNTO2|CASETA PUNTO 2) \(la foto de su INE está en ese teléfono\)/.test(pl),
     'En planta: los que siguen dentro con credencial temporal, aparte, y en qué teléfono está la foto de su INE: ' + pl.slice(0, 320));
  await A.p.fill('#planta-buscar', '0611'); await A.p.waitForTimeout(200);
  ok(/Con credencial temporal · 1/.test(await texto(A.p, '#tarjeta-lista')), 'el buscador los encuentra por su número');

  // ══ 9) Lo que se quedó en la cola de un teléfono se sube desde el inicio de sesión (con su llave) ══
  const L = await telefono(b, ses('punto4'), { app: false });
  await L.p.goto(B + 'login.html'); await L.p.waitForTimeout(800);
  await L.p.evaluate(l => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => {
    const t = r.result.transaction('cola', 'readwrite');
    t.objectStore('cola').put({ uid: 'tmp-pendiente-000001', clase: 'temporal', tipo: 'salida', capturado: new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }),
      lugar: 'ACCESO', nota: '', credencial: 'ATC-0077', clave: 'ATC77', persona: '', identificacion: '', origen: 'tarjeta', cuenta: 'PUNTO4', llave: l });
    t.oncomplete = ok; }; }), llave('punto4'));
  await L.p.reload(); await L.p.waitForTimeout(4000);
  ok(tmpDe('ATC-077').split('\n')[1] === 'S|ATC-077|||tarjeta|punto4', 'desde el inicio de sesión se sube la salida temporal (en la cola «ATC-0077»: se escribe como su ingreso), a nombre de quien la capturó: ' + tmpDe('ATC-077').replace(/\n/g, ' / '));

  for (const [n, x] of [['punto1', p], ['punto2', q], ['sin app', N.p], ['admin', A.p], ['login', L.p]]) ok(!x.errores.length, 'sin errores en ' + n + (x.errores.length ? ': ' + x.errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
