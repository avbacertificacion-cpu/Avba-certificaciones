// Foto de la credencial: pantalla de la caseta con el lector simulado (regresa una foto) contra la API real
// local (base de prueba). La foto de la credencial se queda SÓLO en el teléfono (al servidor sube la
// información) y NUNCA en el servidor: no hay regla que la suba y el servidor no la guarda aunque le llegue. Las fotos
// de antes que sigan en el servidor, Administración las puede borrar. Credencial ficticia con el mismo formato.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
  body: JSON.stringify({ action: accion, token: tok, payload })
})).json();
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase() });
// Sin la base cargada el registro queda sin nombre: lo que leyó la cámara está aparte, en accesos_lecturas (sólo evidencia)
const fila = cod => { const r = sql(`SELECT CONCAT_WS('|', a.origen, IF(a.nombre <> '', a.nombre, UPPER(COALESCE(l.nombre_leido, ''))), a.foto, a.foto_mini, a.tipo, a.nombre)
  FROM accesos_registros a LEFT JOIN accesos_lecturas l ON l.clase = 'R' AND l.uid = a.uid WHERE a.codigo='${cod}' ORDER BY a.id DESC LIMIT 1`); return r ? r.split('|') : null; };

async function equipo(b, sesion, conLector, subirFotos) {
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  if (subirFotos) await ctx.route(/ACCESOS_TARJETA_REGLAS/, async r => {          // la regla subirFotos: true (como antes)
    const res = await r.fetch(), j = await res.json(); j.reglas.subirFotos = true;
    await r.fulfill({ response: res, json: j });
  });
  await ctx.addInitScript(([s, conLector]) => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    window.__lecturas = []; window.__opciones = [];
    if (conLector) window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
      leer: (o) => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
      abrir: () => Promise.resolve({})
    } } };
  }, [sesion, conLector]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  // Lo que el teléfono manda al servidor (para comprobar que la foto de la credencial no viaja)
  p.envios = [];
  p.on('request', q => { if (q.method() !== 'POST' || !/api\/index\.php/.test(q.url())) return;
    const buf = q.postDataBuffer(), c = buf ? buf.toString('latin1') : '', m = /name="action"\r\n\r\n([^\r]+)/.exec(c);
    if (m) p.envios.push({ accion: m[1], foto: /name="foto"/.test(c), bytes: c.length }); });
  // Reloj del navegador a las 10:00 de hoy: los guardias de prueba son de día y Administración ve el
  // turno en curso por reloj; así la prueba no depende de la hora a la que se corre.
  await p.clock.setFixedTime(new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }) + 'T10:00:00-06:00'));
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(1800);
  return { ctx, p };
}
async function leer(p, lectura, tipo = 'ent') {
  await p.evaluate(l => window.__lecturas.push(l), lectura);
  await p.click('.cap.' + tipo); await p.waitForTimeout(700);
}

(async () => {
  // Estado: Punto 1 con su cuenta, sin equipo; sin registros
  sql("DELETE FROM accesos_registros");
  const b = await chromium.launch();

  // Foto de una credencial ficticia (como la toma la cámara: de pie, 720 × 1280)
  const g = await b.newPage({ viewport: { width: 720, height: 1280 } });
  await g.setContent(`<body style="margin:0;background:#6b6f76;display:flex;align-items:center;justify-content:center;height:1280px;font-family:Arial">
    <div style="width:470px;height:745px;background:#f4f6f9;border-radius:22px;box-shadow:0 0 0 6px #1b2f5a;padding:24px;box-sizing:border-box;font-weight:bold">
      <div style="width:170px;height:210px;background:#9aa3ad;margin:20px auto"></div>
      <div style="background:#1d5fa8;color:#fff;border-radius:40px;text-align:center;font-size:44px;padding:8px;margin:18px 40px">ID: 00287</div>
      <div style="font-size:24px;line-height:1.5">NOMBRE: RAMIRO ESTEBAN<br>&nbsp;&nbsp;&nbsp;&nbsp;VILLARREAL DUARTE<br>EMPRESA: MONTAJES DEL NORTE<br>CARGO: AYUDANTE<br>NSS: 12345678901</div>
      <div style="background:#1b2f5a;color:#fff;text-align:center;font-size:26px;margin-top:22px;padding:10px">CREDENCIAL DE ACCESO</div></div></body>`);
  const foto = (await g.screenshot({ type: 'jpeg', quality: 80 })).toString('base64');
  await g.close();
  ok(foto.length > 20000, 'foto de prueba: ' + Math.round(foto.length * 0.75 / 1024) + ' KB');

  const archivosFotos = () => execSync(`find "${D}../../../uploads/accesos/fotos" -type f 2>/dev/null | wc -l`).toString().trim();
  const antes = archivosFotos();

  // ── Caseta (Punto 1): la foto se queda en el teléfono ──
  const K = await equipo(b, ses('punto1'), true);
  ok(K.p.errores.length === 0 && (await K.p.inputValue('#lugar')) === 'ACCESO', 'la caseta abre en el acceso');
  // 1) Lectura con foto
  await leer(K.p, { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', foto, ms: 900 });
  const hecho = await K.p.$eval('#hecho', e => ({ vis: !e.hidden, txt: e.innerText.replace(/\s+/g, ' '), img: !!e.querySelector('img.foto') }));
  ok(hecho.vis && hecho.img && /Foto de la credencial · guardada sólo en este equipo/.test(hecho.txt), 'confirmación con la miniatura: «' + hecho.txt + '»');
  await K.p.screenshot({ path: D + 'evid_hecho.png' });
  ok((await K.p.evaluate(() => window.__opciones[0] && window.__opciones[0].foto)) === true, 'la pantalla le pide la foto al lector (reglas: foto)');
  await K.p.waitForTimeout(3500);
  let f = fila('00287');
  ok(f && f[0] === 'tarjeta' && f[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && f[2] === '' && f[3] === '' && (f[5] || '') === '',
     'en el servidor: el ID y, aparte, lo que leyó la cámara; sin foto y sin nombre guardado (no hay base) (' + (f || []).join(' · ') + ')');
  ok(archivosFotos() === antes, 'no se subió ningún archivo de foto');
  let lista = await K.p.$$eval('#lista li.reg', l => l.map(x => ({ t: x.innerText.replace(/\s+/g, ' '), img: !!x.querySelector('img[data-local]') })));
  ok(lista.length === 1 && lista[0].img && /00287/.test(lista[0].t), 'en su lista se ve la foto guardada en el teléfono');
  await K.p.click('#lista img[data-local]'); await K.p.waitForTimeout(800);
  const vl = await K.p.evaluate(() => { const i = document.getElementById('foto-grande'); return { vis: !document.getElementById('v-foto').hidden, cargada: i.complete && i.naturalHeight > i.naturalWidth, pie: document.getElementById('foto-pie').textContent }; });
  ok(vl.vis && vl.cargada && /ENTRADA 001/.test(vl.pie) && /sólo en este equipo/.test(vl.pie), 'al tocarla se ve completa (de pie): «' + vl.pie + '»');
  await K.p.click('#foto-cerrar');

  // 2) ID escrito a mano: tampoco sube la foto
  await leer(K.p, { codigo: '412', nombre: '', manual: true, foto, ms: 6000 }, 'sal');
  await K.p.waitForTimeout(3500);
  f = fila('412');
  ok(f && f[0] === 'manual' && f[4] === 'salida' && f[2] === '', 'ID escrito a mano: se guarda sin foto en el servidor (origen manual)');

  // 3) App anterior (sin foto): se guarda igual
  await leer(K.p, { codigo: '00733', nombre: 'Maria Fernanda Rios', ms: 800 });
  await K.p.waitForTimeout(3500);
  f = fila('00733');
  ok(f && f[0] === 'tarjeta' && f[2] === '', 'lectura sin foto (app anterior): se guarda igual');
  lista = await K.p.$$eval('#lista li.reg', l => l.map(x => ({ t: x.innerText.replace(/\s+/g, ' '), tarj: !!x.querySelector('.tarj') })));
  ok(lista.some(x => /00733/.test(x.t) && x.tarj), 'y en la lista lleva el ícono de tarjeta');

  // 4) Sin señal: en cola con su miniatura; al volver la señal sube sólo la información
  await K.ctx.setOffline(true);
  await leer(K.p, { codigo: '00500', nombre: 'Luis Mora Diaz', foto, ms: 900 });
  await K.p.waitForTimeout(1500);
  const pend = await K.p.$$eval('#lista li.reg', l => l.filter(x => /00500/.test(x.innerText)).map(x => ({ cola: /En cola/.test(x.innerText), img: !!x.querySelector('img') })));
  ok(pend.length === 1 && pend[0].cola && pend[0].img, 'sin señal: «En cola» con su foto');
  ok(fila('00500') === null, 'todavía no está en el servidor');
  await K.ctx.setOffline(false);
  await K.p.evaluate(() => window.dispatchEvent(new Event('online')));
  await K.p.waitForTimeout(4000);
  f = fila('00500');
  ok(f && f[1] === 'LUIS MORA DIAZ' && f[2] === '' && archivosFotos() === antes, 'al volver la señal se envía la información, sin la foto');
  // Las fotos del teléfono duran diasFotosLocales días (7): una más vieja se borra al abrir
  await K.p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => { const t = r.result.transaction('fotos', 'readwrite'); t.objectStore('fotos').put({ uid: 'vieja', creado: Date.now() - 8 * 86400000, mini: '' }); t.oncomplete = ok; }; }));
  await K.p.reload(); await K.p.waitForTimeout(2000);
  const quedan = await K.p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => { const q = r.result.transaction('fotos').objectStore('fotos').getAllKeys(); q.onsuccess = () => ok(q.result); }; }));
  ok(quedan.length === 3 && quedan.indexOf('vieja') < 0, 'en el teléfono quedan las 3 fotos de esta semana; la de hace 8 días se borró (' + quedan.length + ')');
  ok(!K.p.errores.length, 'sin errores de JavaScript (caseta)' + (K.p.errores.length ? ': ' + K.p.errores.join(' | ') : ''));

  // ── Administración (otro equipo): ve la información, no las fotos ──
  const A = await equipo(b, ses('admin'), false);
  await A.p.click('#f-planta'); await A.p.waitForTimeout(1500);
  await A.p.click('#lista li[data-persona="00287"]'); await A.p.waitForTimeout(1200);
  ok((await A.p.$$('#per-movs .mov-fotos img')).length === 0 && /00287/.test(await A.p.textContent('#per-id')), 'en sus entradas y salidas está el registro, sin foto');
  await A.p.click('#per-cerrar');

  // ── Ya no hay regla para subirlas: aunque el servidor mandara subirFotos: true, la foto NO sube ──
  const S = await equipo(b, ses('punto1'), true, true);
  await leer(S.p, { codigo: '00316', nombre: 'Pedro Vega Cruz', foto, ms: 900 });
  await S.p.waitForTimeout(3500);
  f = fila('00316');
  ok(f && f[2] === '' && f[3] === '' && archivosFotos() === antes, 'aunque una regla pidiera subirlas, la foto de la credencial no sube (' + (f || []).slice(2, 4).join(' · ') + ')');
  // …y si un teléfono con la página anterior manda la foto, el servidor la ignora: guarda sólo la información
  const conFoto = async campos => { const fd = new FormData(); for (const [k, v] of Object.entries(campos)) fd.append(k, v);
    fd.append('foto', new Blob([Buffer.from(foto, 'base64')], { type: 'image/jpeg' }), 'cred.jpg');
    return (await fetch(API, { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: fd })).json(); };
  let rf = await conFoto({ action: 'ACCESO_REGISTRAR', uid: 'evid-foto-0000001', tipo: 'entrada', codigo: '00733', origen: 'tarjeta' });
  ok(rf.status === 'success' && sql("SELECT CONCAT(foto, '|', foto_mini) FROM accesos_registros WHERE uid='evid-foto-0000001'") === '|' && archivosFotos() === antes, 'una foto de credencial que llegue al servidor no se guarda');
  rf = await conFoto({ action: 'ACCESO_REGISTRAR', uid: 'evid-foto-0000002', tipo: 'entrada' });
  ok(rf.status === 'error' && rf.codigo === 'SIN_ID' && /no se guardan en el servidor/.test(rf.message) && sql("SELECT COUNT(*) FROM accesos_registros WHERE uid='evid-foto-0000002'") === '0' && archivosFotos() === antes,
     'sin ID no hay registro: la foto ya no hace de registro (' + rf.message + ')');
  rf = await conFoto({ action: 'ACCESO_INCIDENCIA', uid: 'evid-foto-0000003', incidencia: 'CONDUCTA', codigo: '00733' });
  ok(rf.status === 'success' && sql("SELECT CONCAT(foto, '|', foto_mini) FROM accesos_incidencias WHERE uid='evid-foto-0000003'") === '|' && archivosFotos() === antes, 'la foto de una incidencia tampoco se guarda en el servidor');
  rf = await conFoto({ action: 'ACCESO_INCIDENCIA', uid: 'evid-foto-0000004', incidencia: 'CONDUCTA' });
  ok(rf.status === 'error' && /quién es/.test(rf.message), 'una incidencia sólo con foto ya no se acepta: hace falta su ID o su nombre');

  // ── Fotos de ANTES (se subieron cuando se permitía): Administración las ve y puede borrarlas del servidor ──
  const dirF = D + '../../../uploads/accesos/fotos/2026/01/';
  execSync(`mkdir -p "${dirF}"`);
  fs.writeFileSync(dirF + 'vieja316.jpg', Buffer.from(foto, 'base64')); fs.writeFileSync(dirF + 'vieja316_m.jpg', Buffer.from(foto, 'base64'));
  sql(`UPDATE accesos_registros SET foto='fotos/2026/01/vieja316.jpg', foto_mini='fotos/2026/01/vieja316_m.jpg' WHERE codigo='00316' ORDER BY id DESC LIMIT 1`);
  f = fila('00316');
  const ruta = D + '../../../uploads/accesos/' + f[2];
  ok(fs.existsSync(ruta), 'un registro de antes, con su foto en el servidor');
  await A.p.reload(); await A.p.waitForTimeout(1500);
  await A.p.click('#f-planta'); await A.p.waitForTimeout(1500);
  await A.p.click('#lista li[data-persona="00316"]'); await A.p.waitForTimeout(1200);
  const fotosMov = await A.p.$$eval('#per-movs .mov-fotos img', l => l.map(i => ({ ok: i.complete && i.naturalWidth > 0 })));
  ok(fotosMov.length === 1 && fotosMov[0].ok, 'Administración ve la foto que se subió antes');
  await A.p.click('#per-movs .mov-fotos img'); await A.p.waitForTimeout(1000);
  const visor = await A.p.evaluate(() => {
    const v = document.getElementById('v-foto'), img = document.getElementById('foto-grande');
    const r = img.getBoundingClientRect(), enc = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { vis: !v.hidden, encima: enc === img, cargada: img.complete && img.naturalWidth > 0, pie: document.getElementById('foto-pie').textContent };
  });
  ok(visor.vis && visor.encima && visor.cargada && /ID 00316 · ENTRADA/.test(visor.pie), 'al tocarla se agranda por encima: «' + visor.pie + '»');
  await A.p.screenshot({ path: D + 'evid_grande.png' });
  ok(!A.p.errores.length && !S.p.errores.length, 'sin errores de JavaScript (administración y caseta)');

  // ── PDF con fotos del turno (sólo sirve para las fotos de antes): la foto lleva su ID y nombre ──
  const turno = sql(`SELECT CONCAT(turno_fecha,'-',turno) FROM accesos_registros WHERE codigo='00316' LIMIT 1`);
  const pdf = await post('ACCESOS_PDF', 'tok-admin', { turno, incluir: 'ambos' });
  ok(pdf.status === 'success', 'PDF con fotos del turno ' + turno + ': ' + (pdf.message || pdf.status));
  const rutaPdf = D + '../../../uploads/accesos/pdf/' + (pdf.archivo || '');
  const texto = pdf.archivo && fs.existsSync(rutaPdf) ? execSync(`pdftotext -layout "${rutaPdf}" -`).toString() : '';
  ok(/ID 00316/.test(texto) && /PEDRO VEGA CRUZ/.test(texto), 'en el PDF la foto lleva el ID y el nombre');

  // ── Borrar del servidor las fotos de antes (sólo Administración AVBA) ──
  await A.p.reload(); await A.p.waitForTimeout(2000);
  const aviso = (await A.p.textContent('#fotos-servidor-txt')).replace(/\s+/g, ' ');
  ok(await A.p.isVisible('#pdf-fotos') && /sólo se guardan en los teléfonos/.test(aviso) && /1 registro/.test(aviso) && /1 PDF de fotos/.test(aviso) && await A.p.isVisible('#btn-borrar-fotos'),
     'Administración ve cuántas fotos de antes quedan en el servidor y el botón para borrarlas: «' + aviso + '»');
  await A.p.screenshot({ path: D + 'evid_borrar.png' });
  let rb = await post('ACCESOS_FOTOS_BORRAR', 'tok-punto1', { confirmar: 1 });
  ok(rb.status === 'error' && fs.existsSync(ruta), 'el guardia no puede borrarlas');
  rb = await post('ACCESOS_FOTOS_BORRAR', 'tok-admin', {});
  ok(rb.status === 'error' && fs.existsSync(ruta), 'sin confirmar no se borra nada');
  await A.p.click('#btn-borrar-fotos'); await A.p.waitForTimeout(2500);       // el diálogo de confirmación se acepta solo
  ok(!fs.existsSync(ruta) && !fs.existsSync(rutaPdf) && archivosFotos() === '0', 'al borrarlas, las fotos y el PDF de fotos desaparecen del servidor');
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE foto <> '' OR foto_mini <> ''") === '0' && sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00316'") !== '0', 'los registros se quedan (ID, nombre y hora), ya sin foto');
  ok(await A.p.isHidden('#pdf-fotos'), 'y la sección de fotos de antes ya no aparece');
  ok(!A.p.errores.length, 'sin errores de JavaScript (borrar fotos)' + (A.p.errores.length ? ': ' + A.p.errores.join(' | ') : ''));
  // Lo que mandaron los teléfonos: registros e incidencias, nunca con la foto de la credencial (también con la regla
  // «subirFotos» de antes); el servidor la ignoraría, pero no debe ni viajar
  const env = [...K.p.envios, ...S.p.envios].filter(e => e.accion === 'ACCESO_REGISTRAR' || e.accion === 'ACCESO_INCIDENCIA');
  ok(env.length >= 3 && env.every(e => !e.foto && e.bytes < 6000), 'los teléfonos mandaron ' + env.length + ' registros e incidencias, ninguno con la foto de la credencial (el más grande: ' + Math.max(0, ...env.map(e => e.bytes)) + ' bytes)');
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
