// TMZ: EL RESULTADO DE CADA LECTURA, SIN FOTOGRAFÍAS Y SIN NADA QUE TOCAR (reglas tarjeta.resultadoSimple, fotoPersona, foto y entradaSalidaSeg; cuidado 59).
// Pedido del usuario (24/12/2026): «vamos a quitar el tema de las fotografías… si ya se le negó el acceso por parte de cualquiera de las cuentas, la
// pantalla debe marcar completamente en rojo y decir que el personal no está autorizado para entrar. El registro de las entradas y las salidas debe ser
// automático. Cuando un QR se lee, debe aparecer en verde si está autorizado, en rojo si no. Y si vuelve a leer el QR, debe aparecer como salida marcada.
// No necesitamos que la persona apruebe o desapruebe. Y hay que hacer una validación, que el QR no se pueda leer continuamente».
//  1) Verde y entrada; sin botones, sin foto. 2) El QR quieto frente a la cámara: un solo registro. 3) Muy pronto: no se registra; después, su salida.
//  4) Negada por la planta, por la caseta o por Administración: toda la pantalla en rojo. 5) Negada estando adentro: su salida cuenta. 6) Autorizar, en
//  «Buscar persona». 7) Una incidencia no cambia el color. 8) Sin señal. 9) La lista. 10) El servidor no guarda ni entrega fotografías.
// Con las reglas de verdad de la planta (plantas.sh); la cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const TMZ = 'http://localhost:8796/controlaccesos-tmz/', CAP = process.env.CA_CAPTURAS || '', CLAVE = 'prueba-local';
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

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d'); window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();         // (una cara: la que antes se fotografiaba)
    const i = window.__cam.img; if (i) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(i, 220, 790, 280, 280); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function equipo(b, rol, usuario, nombre, modo, { ancho = 800, alto = 1280 } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([s, modo]) => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_tmz_sesion', JSON.stringify(s)); if (modo) localStorage.setItem('ca_tmz_accesos_modo_equipo', JSON.stringify(modo)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 2500;
  }, [{ token: 'tok-' + usuario, rol, usuario, nombre, turno: '', modo: '', llave_envio: llave(usuario), expira: '2099-01-01 00:00:00' }, modo]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(TMZ + 'accesos.html');
  await p.waitForFunction(() => !!window.jsQR && !!JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'), null, { timeout: 12000 });
  await p.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 8; }, null, { timeout: 12000 });
  return { ctx, p };
}
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const panel = p => p.evaluate(() => {
  const x = document.querySelector('#lqr .lqr-panel'); if (!x || x.hidden) return null;
  const r = x.getBoundingClientRect(), m = (getComputedStyle(x).backgroundColor.match(/\d+/g) || []).map(Number);
  return { clase: x.className.replace('lqr-panel', '').trim(), texto: x.textContent.replace(/\s+/g, ' ').trim(), titulo: x.querySelector('.lqr-p-tit').textContent, botones: x.querySelectorAll('button').length,
           fotos: x.querySelectorAll('img,.lqr-p-fig').length, toda: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight, rgb: m,
           cabe: [...x.querySelectorAll('.lqr-p-tit,.lqr-p-nom,.lqr-p-lin li')].every(e => { const c = e.getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth + 1; }) };
});
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
async function pasar(p, qr, re = 'REGISTRADA|NO AUTORIZADO') {
  await sinPanel(p); await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await esperaPanel(p, re); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const PAUSA = 10500;                                                            // la regla de la planta: 10 s desde que se registró (y 6 s sin ver el QR)
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: `${CAP}/simple_${n}.png` }); };
async function salir(p) {
  await sinPanel(p); const c = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await p.mouse.down(); await espera(2600); await p.mouse.up();
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
}
const rojo = x => x && x.clase === 'rojo' && x.toda && x.rgb[0] > 140 && x.rgb[1] < 70 && x.rgb[2] < 70 && !x.botones && !x.fotos && x.cabe;

(async () => {
  const b = await chromium.launch();
  try {
    let r = await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', correos: 'obra@montajes-demo.com' });
    const M = r.clave || sql('SELECT clave FROM base_empresas LIMIT 1'), id = {};
    for (const [k, nombre, apto, nota] of [['ramiro', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'SI', ''], ['lucia', 'LUCIA FERNANDA OCHOA MIRELES', 'NO', 'Falta su examen médico'], ['pedro', 'PEDRO VEGA CRUZ', '', ''],
      ['norma', 'NORMA ISELA TREVIÑO GARZA', 'SI', ''], ['jorge', 'JORGE ALBERTO CANTU SALAZAR', 'SI', ''], ['ana', 'ANA PAULINA ESCOBEDO RIVAS', 'SI', ''], ['tomas', 'TOMAS ARRIAGA LEDEZMA', 'SI', ''], ['elisa', 'ELISA CORONADO PRUNEDA', 'SI', '']]) {
      await post('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: M, nombre, apto, nota }); id[k] = sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`);
    }
    ok(Object.values(id).every(x => /^3\d{4}$/.test(x)), 'ocho personas en la base: ' + Object.values(id).join(', '));
    // Una fotografía de las pruebas de antes: sigue en el servidor, pero ya no se enseña ni se entrega
    await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: ['crea-la-tabla-1'] });
    sql(`INSERT INTO personal_fotos (uid, clave, codigo, foto, foto_mini, tomada, recibido, vigente) VALUES ('foto-de-antes-1', '${id.elisa}', '${id.elisa}', 'personas/x.jpg', 'personas/x_m.jpg', NOW(), NOW(), 1)`);
    const G = await equipo(b, 'ACCESOS', 'punto1', 'CASETA PUNTO 1', 'A'), p = G.p;
    const reglas = await p.evaluate(() => JSON.parse(localStorage.getItem('ca_tarjeta_reglas')));
    ok(reglas.entradaSalidaSeg === 10 && reglas.resultadoSimple === true && reglas.fotoPersona === false && reglas.foto === false, 'las reglas de la planta: 10 segundos, resultado sin botones y sin fotografías');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });

    // ══ 1) Verde y su entrada, sola ══
    let x = await pasar(p, id.ramiro), t0 = Date.now();
    ok(x.clase === 'verde' && x.toda && /ENTRADA REGISTRADA/.test(x.titulo) && /RAMIRO ESTEBAN/.test(x.texto), 'autorizada: toda la pantalla en VERDE, «ENTRADA REGISTRADA»');
    ok(!x.botones && !x.fotos && !/foto|📷|SIN PERMISOS|¿/i.test(x.texto), 'sin botones, sin fotografía y sin preguntas: ' + x.texto); await foto(p, 'verde');
    ok(await hasta(() => regs(id.ramiro) === 'entrada'), 'y quedó registrada sin tocar nada');
    await espera(2600);
    ok(await p.evaluate(() => { const l = document.getElementById('lqr'); return !l.hidden && !l.classList.contains('modo-foto') && !l.classList.contains('congelada'); }), 'la primera vez ya no se le toma su foto: la cámara sigue leyendo');

    // ══ 2) El QR quieto frente a la cámara no se lee una y otra vez ══
    await sinPanel(p); await p.evaluate(u => window.__qr(u), svgQR(id.jorge)); await esperaPanel(p, 'ENTRADA REGISTRADA'); await sinPanel(p);
    ok(await hasta(() => p.evaluate(() => /Ya se leyó este QR: retíralo/.test(document.querySelector('#lqr .lqr-estado').textContent)), 4000), 'se queda enfrente: «' + await txt(p, '#lqr .lqr-estado') + '»'); await foto(p, 'repetido');
    await espera(14000);
    ok(regs(id.jorge) === 'entrada' && !await panel(p), '18 segundos con el mismo QR a la vista: una sola entrada, nunca su salida');
    await p.evaluate(() => window.__qr(null));
    ok(await hasta(() => p.evaluate(() => /Acerca el QR/.test(document.querySelector('#lqr .lqr-estado').textContent)), 4000), 'al retirarlo, la cámara vuelve a pedir un QR');

    // ══ 3) Vuelve a pasar: su salida ══
    ok(Date.now() - t0 > PAUSA, '(ya pasaron más de 10 segundos)');
    x = await pasar(p, id.ramiro); ok(x.clase === 'azul' && x.toda && /SALIDA REGISTRADA/.test(x.titulo) && /Entró a las/.test(x.texto) && !x.botones && !x.fotos, 'vuelve a pasar su QR: SALIDA REGISTRADA, sola'); await foto(p, 'azul');
    ok(await hasta(() => regs(id.ramiro) === 'entrada,salida'), 'entrada y salida en el servidor');
    x = await pasar(p, id.ana); ok(x.clase === 'verde', 'otra persona, enseguida: su entrada (la pausa es de cada QR, la fila no espera)'); await hasta(() => regs(id.ana) === 'entrada');
    await espera(6300); x = await pasar(p, id.ana, 'YA REGISTRADA');
    ok(x.clase === 'verde' && /ENTRADA YA REGISTRADA/.test(x.titulo) && /Para marcar su SALIDA, vuelve a pasar el QR/.test(x.texto) && !x.botones && regs(id.ana) === 'entrada', 'el mismo QR antes de 10 segundos: lo dice y no la saca: ' + x.texto); await foto(p, 'pronto');
    await espera(6300); x = await pasar(p, id.ana); ok(/SALIDA REGISTRADA/.test(x.titulo) && await hasta(() => regs(id.ana) === 'entrada,salida'), 'y pasados unos segundos, su salida');
    await espera(PAUSA); x = await pasar(p, id.ana); ok(x.clase === 'verde' && await hasta(() => regs(id.ana) === 'entrada,salida,entrada'), 'si regresa, otra vez su entrada');

    // ══ 4) Quien no está autorizado, lo haya negado quien lo haya negado ══
    const NO = /PERSONAL NO AUTORIZADO PARA ENTRAR/;
    x = await pasar(p, id.lucia); ok(rojo(x) && NO.test(x.titulo) && /LUCIA/.test(x.texto) && /FALTA SU EXAMEN MÉDICO/.test(x.texto), 'la negó el administrador de la planta: toda la pantalla en ROJO, con el motivo: ' + x.texto); await foto(p, 'rojo');
    ok(regs(id.lucia) === '', 'y no se registró nada');
    await post('CASETA_APTO', 'tok-punto2', { codigo: id.norma, apto: 'NO', motivo: 'Aliento alcohólico' });
    x = await pasar(p, id.norma); ok(rojo(x) && NO.test(x.titulo) && /ALIENTO ALCOHÓLICO/.test(x.texto) && regs(id.norma) === '', 'la negó OTRA cuenta de caseta hace un momento: rojo aquí también');
    await post('CASETA_APTO', 'tok-admin', { codigo: id.tomas, apto: 'NO', motivo: 'Terminó su contrato' });
    x = await pasar(p, id.tomas); ok(rojo(x) && NO.test(x.titulo) && /TERMINÓ SU CONTRATO/.test(x.texto) && regs(id.tomas) === '', 'la negó Administración AVBA: rojo');
    x = await pasar(p, id.pedro); ok(rojo(x) && NO.test(x.titulo) && regs(id.pedro) === '', 'nadie la ha autorizado todavía: rojo');
    x = await pasar(p, '39999'); ok(rojo(x) && NO.test(x.titulo), 'no está en la base: rojo');
    await espera(6500); x = await pasar(p, id.lucia); ok(rojo(x) && regs(id.lucia) === '', 'si la negada insiste, otra vez rojo: nunca se le marca entrada ni salida');
    await post('VETO_AGREGAR', 'tok-admin', { codigo: id.elisa, motivo: 'Agresión a un guardia' });
    x = await pasar(p, id.elisa); ok(rojo(x) && NO.test(x.titulo) && /AGRESIÓN A UN GUARDIA/i.test(x.texto) && regs(id.elisa) === '', 'vetada: rojo, con el mismo letrero (y su fotografía de antes no sale)');

    // ══ 5) La niegan estando adentro ══
    await post('CASETA_APTO', 'tok-planta', { codigo: id.ana, apto: 'NO', motivo: 'Lo pidió la planta' }); await post('BASE_PERSONA_APTO', 'tok-planta', { ids: [id.ana], apto: 'NO', nota: 'Lo pidió la planta' });
    x = await pasar(p, id.ana); ok(rojo(x) && /SALIDA REGISTRADA/.test(x.titulo) && /YA NO ESTÁ AUTORIZADO PARA ENTRAR/.test(x.texto) && await hasta(() => regs(id.ana) === 'entrada,salida,entrada,salida'), 'estaba adentro cuando la negaron: su salida sí cuenta, en rojo: ' + x.texto); await foto(p, 'rojo_salida');
    await espera(PAUSA); x = await pasar(p, id.ana); ok(rojo(x) && NO.test(x.titulo) && regs(id.ana) === 'entrada,salida,entrada,salida', 'y ya no vuelve a entrar');

    // ══ 7) Una incidencia se dice, pero sigue en verde ══
    await espera(800); r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('inc'), tipo: 'incidencia', incidencia: 'SIN_CASCO', detalle: 'Se le llamó la atención', codigo: id.ramiro, capturado: hace(30), lugar: 'ACCESO' });
    if (r.status !== 'success') r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('inc'), tipo: 'incidencia', incidencia: 'OTRO', detalle: 'Se le llamó la atención', codigo: id.ramiro, capturado: hace(30), lugar: 'ACCESO' });
    x = await pasar(p, id.ramiro); ok(r.status === 'success' && x.clase === 'verde' && /INCIDENCIA/.test(x.texto) && !x.botones, 'autorizada con una incidencia: VERDE, con la incidencia escrita: ' + x.texto.slice(0, 120)); await foto(p, 'verde_incidencia');

    // ══ 8) Sin señal ══
    await hasta(() => regs(id.ramiro).endsWith('entrada')); await espera(PAUSA); await G.ctx.setOffline(true);
    x = await pasar(p, id.norma); ok(rojo(x) && NO.test(x.titulo), 'sin internet: la negada sigue en rojo');
    x = await pasar(p, id.ramiro); ok(x.clase === 'azul' && /SALIDA REGISTRADA/.test(x.titulo), 'y la autorizada marca su salida');
    await G.ctx.setOffline(false); ok(await hasta(() => regs(id.ramiro) === 'entrada,salida,entrada,salida', 40000), 'al volver la señal llega: ' + regs(id.ramiro));

    // ══ 9) La lista, sin fotografías; 6) autorizar, en «Buscar persona» ══
    await salir(p); await p.waitForSelector('#lista li.reg', { timeout: 12000 });
    ok(await p.evaluate(() => !document.querySelector('#lista img') && !document.querySelector('#lista [data-ingreso]') && document.getElementById('nota-ingreso-foto').hidden), 'la lista de entradas y salidas, sin fotografías');
    ok(await p.evaluate(() => new Promise(ok => { const q = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]); q.then(async l => { let n = 0; for (const d of l) await new Promise(f => { const a = indexedDB.open(d.name); a.onsuccess = () => { const db = a.result; if (![...db.objectStoreNames].includes('fotos')) { db.close(); f(); return; } const c = db.transaction('fotos').objectStore('fotos').count(); c.onsuccess = () => { n += c.result; db.close(); f(); }; }; a.onerror = f; }); ok(n === 0); }); })), 'y en el equipo no quedó ninguna foto guardada');
    await p.fill('#buscar-q', id.lucia); await p.press('#buscar-q', 'Enter'); await p.waitForSelector('#per-ficha [data-aut=SI]', { timeout: 9000 });
    const ficha = await txt(p, '#per-ficha'); ok(!/foto/i.test(ficha) && !await p.$('#per-ficha .foto'), '«Buscar persona» ya no enseña ni pide su fotografía: ' + ficha); await foto(p, 'ficha');
    await p.click('#per-ficha [data-aut=SI]'); await p.fill('#aut-pass', CLAVE); await p.click('#aut-ok'); await p.waitForSelector('#per-ficha [data-aut=NO]', { timeout: 9000 }); await p.click('#per-cerrar');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 }); x = await pasar(p, id.lucia);
    ok(x.clase === 'verde' && await hasta(() => regs(id.lucia) === 'entrada'), 'el guardia la autoriza desde «Buscar persona» y su siguiente lectura es verde');
    ok(sql("SELECT COUNT(*) FROM personal_fotos WHERE uid <> 'foto-de-antes-1'") === '0', 'en toda la prueba no se tomó ninguna fotografía');
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await G.ctx.close();

    // El letrero rojo cabe en un teléfono
    const T = await equipo(b, 'ACCESOS', 'punto2', 'CASETA PUNTO 2', 'A', { ancho: 360, alto: 640 }); await T.p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    x = await pasar(T.p, id.norma); ok(rojo(x) && x.cabe, 'en un teléfono de 360 px, el rojo también llena la pantalla y el letrero cabe'); await foto(T.p, 'rojo_telefono'); await T.ctx.close();

    // ══ 10) El servidor ══
    const jpg = execSync("php -r '$i=imagecreatetruecolor(300,400); ob_start(); imagejpeg($i); echo base64_encode(ob_get_clean());'").toString();
    const f = new FormData(); f.append('action', 'PERSONA_FOTO'); f.append('uid', 'foto-pagina-vieja-1'); f.append('codigo', id.ramiro); f.append('capturado', hace(0)); f.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'x.jpg');
    r = await (await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: f })).json();
    const fila = sql("SELECT CONCAT(IFNULL(vigente,'-'), '|', foto, '|', quitada_por) FROM personal_fotos WHERE uid='foto-pagina-vieja-1'");
    ok(r.status === 'success' && fila === '-||SIN FOTOGRAFÍAS', 'una tableta con la página de antes manda una fotografía: no se guarda (' + fila + ')');
    r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: ['foto-pagina-vieja-1'] }); ok(r.existen && r.existen['foto-pagina-vieja-1'], '…y la tableta la saca de su cola (no la manda para siempre)');
    const ver = await fetch(TMZ + 'descargar.php?tipo=persona_foto&id=' + sql("SELECT id FROM personal_fotos WHERE uid='foto-de-antes-1'") + '&token=tok-admin'); ok(ver.status !== 200, 'la de antes ya no se entrega: ' + ver.status);
    r = await (await fetch(TMZ + 'api/index.php?action=ACCESOS_PERSONA&id=' + id.elisa, { headers: { Authorization: 'Bearer tok-admin' } })).json(); ok(r.ficha && r.ficha.foto === null, '«Buscar persona»: sin fotografía');
    r = await (await fetch(TMZ + 'api/index.php?action=ACCESOS_ALERTAS_16H&fotos_v=&fotos_desde=0', { headers: { Authorization: 'Bearer tok-punto1' } })).json(); ok(Array.isArray(r.fotos) && !r.fotos.length, 'a las tabletas no se les manda ninguna');
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN'); process.exit(fallas ? 1 : 0);
})();
