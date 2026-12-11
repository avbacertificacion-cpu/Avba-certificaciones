// La pantalla del supervisor (supervisor.html, con el enlace especial: sin cuenta) LEVANTA INCIDENCIAS (api/IncidenciasSupervisor.php;
// cuidado 24). Pedido del usuario: «ellos puedan levantar incidencias, escanear el QR de una persona y que haya opciones
// predeterminadas, mal uso de PP o alguna incidencia general como un trabajo mal ejecutado, sin el equipo adecuado… un cuadro de
// texto… tomar una fotografía… pero prefiero que primero sea la lista y la fotografía sea opcional». Con la cámara simulada (el QR
// del carnet en un lienzo). Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(CDU + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const cuantas = tipo => sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE tipo = '${tipo}'`);
// La foto de la incidencia (inventada: un cuadro de color, como la que toma la cámara del teléfono)
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(1600,1200); imagefill($i,0,0,imagecolorallocate($i,200,120,40)); imagefilledrectangle($i,500,300,1100,900,imagecolorallocate($i,30,60,90)); ob_start(); imagejpeg($i,null,90); echo base64_encode(ob_get_clean());'`).toString(), 'base64');

/* La cámara del equipo, simulada: un lienzo con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#e8c2a0'; g.beginPath(); g.ellipse(640, 330, 150, 200, 0, 0, Math.PI * 2); g.fill();
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/** Toca un botón que abre la cámara, enseña el QR y espera a que se cierre */
async function leerQR(p, boton, texto) {
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  const tit = await p.textContent('#lqr .lqr-tit');
  await p.evaluate(u => window.__qr(u), svgQR(texto));
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return tit;
}
const toast = p => p.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; });
const mias = p => p.evaluate(() => document.getElementById('mis-inc').hidden ? '' : document.getElementById('mis-inc').textContent.replace(/\s+/g, ' '));

(async () => {
  const b = await chromium.launch();
  try {
    // La base de CDU (inventada) y el enlace de los supervisores
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES EJEMPLO' });
    let r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: CDU });
    const url1 = r.url;
    ok(r.status === 'success' && /supervisor\.html#k=/.test(url1 || ''), 'Administración crea el enlace de los supervisores');

    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await ctx.addInitScript(camara);
    const p = await ctx.newPage();
    p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    p.on('dialog', d => d.accept());
    await p.goto(url1);
    await p.waitForFunction(() => /2 personas/.test(document.getElementById('base-tx').textContent), null, { timeout: 10000 });
    await p.waitForFunction(() => !!window.CA_LECTOR_QR, null, { timeout: 8000 });

    // ── 1) El inicio: el botón de los cursos y, abajo, «LEVANTAR INCIDENCIA» ──
    const cajas = await p.evaluate(() => ['b-escanear', 'b-incidencia'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return { alto: r.height, abajo: r.bottom }; }));
    ok(/LEVANTAR INCIDENCIA/.test(await p.textContent('#b-incidencia')) && cajas[1].alto >= 120 && cajas[0].alto >= 400 && cajas[1].abajo <= 915,
       'al abrir: el botón de los cursos y «LEVANTAR INCIDENCIA», los dos grandes y a la vista (' + Math.round(cajas[0].alto) + ' y ' + Math.round(cajas[1].alto) + ' px)');
    await p.screenshot({ path: 'tests/referencia/pantalla/sup_incidencia_inicio.png' });

    // ── 2) «LEVANTAR INCIDENCIA»: escanea el QR y abre la ventana con la lista ──
    const tit = await leerQR(p, '#b-incidencia', 'AVBA-0287');
    ok(/INCIDENCIA/.test(tit), 'la cámara dice «INCIDENCIA»');
    await p.waitForSelector('#v-inc:not([hidden])');
    const per = (await p.textContent('#inc-persona')).replace(/\s+/g, ' ');
    ok(/AVBA-0287/.test(per) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(per) && /CONSTRUCTORA DEMO/.test(per), 'la ventana dice de quién es (carnet, nombre y empresa): ' + per.trim());
    ok(!(await p.isHidden('#res')) && /RAMIRO/.test(await p.textContent('#res')), 'atrás queda su resultado (sus cursos)');
    const ops = await p.$$eval('#inc-tipos [data-tipo]', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(ops.length === 7 && /Mal uso del EPP/.test(ops[0]) && /Trabajo mal ejecutado/.test(ops[1]) && /Sin el equipo adecuado/.test(ops[2]) && /Otra incidencia/.test(ops[6]),
       'primero la lista: ' + ops.map(o => o.replace(/^\S+\s/, '')).map(o => o.split(' ').slice(0, 4).join(' ')).join(' · '));
    ok(await p.isVisible('#inc-quien-c') && await p.isVisible('#inc-foto-b'), 'con el enlace pide su nombre; la foto es un botón aparte (opcional)');
    await p.click('#inc-guardar');
    ok(/Elige qué pasó/.test(await p.textContent('#inc-msg')), 'sin elegir: «Elige qué pasó.»');
    await p.click('#inc-tipos [data-tipo="OTRO"]');
    ok(/escríbelo/.test(await p.textContent('#inc-detalle-lbl')), 'con «Otra incidencia» el comentario se vuelve obligatorio');
    await p.click('#inc-guardar');
    ok(/Escribe qué pasó/.test(await p.textContent('#inc-msg')), '…y sin escribirlo: «Escribe qué pasó.»');
    await p.click('#inc-tipos [data-tipo="EPP"]');
    ok(await p.getAttribute('#inc-tipos [data-tipo="EPP"]', 'aria-checked') === 'true' && await p.getAttribute('#inc-tipos [data-tipo="OTRO"]', 'aria-checked') === 'false',
       'una sola opción: «Mal uso del EPP» marcada');
    await p.fill('#inc-detalle', 'Sin casco en el área de izaje');
    await p.click('#inc-guardar');
    ok(/Escribe tu nombre/.test(await p.textContent('#inc-msg')), 'sin su nombre: «Escribe tu nombre…»');
    await p.fill('#inc-quien', 'Juan Pérez');
    await p.setInputFiles('#inc-archivo', { name: 'incidencia.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await p.waitForSelector('#inc-foto-prev:not([hidden])');
    ok(await p.isHidden('#inc-foto-b') && /Foto lista/.test(await p.textContent('#inc-foto-prev')), 'con la foto: «✔ Foto lista» (tomar otra o quitarla)');
    await p.screenshot({ path: 'tests/referencia/pantalla/sup_incidencia_ventana.png', fullPage: false });
    await p.click('#inc-guardar');
    await p.waitForSelector('#v-inc', { state: 'hidden' });
    const t1 = await toast(p);
    ok(/Incidencia guardada: Mal uso del EPP · RAMIRO/.test(t1) && /Deshacer/.test(t1), 'al guardar: «✔ Incidencia guardada: Mal uso del EPP · RAMIRO…» con «Deshacer»');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo = 'S_EPP' AND foto LIKE 'incidencias/%'") === '1'), 'llega al servidor con su foto');
    ok(sql("SELECT CONCAT(codigo, '|', nombre, '|', usuario_nombre, '|', detalle, '|', origen) FROM accesos_incidencias WHERE tipo = 'S_EPP'")
       === '00287|RAMIRO ESTEBAN VILLARREAL DUARTE|JUAN PÉREZ|Sin casco en el área de izaje|supervisor', '…con su ID, el nombre de la base, quién la levantó y el comentario');
    const ancho = +execSync(`php -r '$i=getimagesize("/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/" . trim(shell_exec("mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e \\"SELECT foto FROM accesos_incidencias WHERE tipo=\\x27S_EPP\\x27\\"")));echo $i[0];'`).toString();
    ok(ancho > 0 && ancho <= 1400, 'la foto se achicó en el teléfono (1600 px → ' + ancho + ' px): sube rápido');
    ok(await hasta(async () => /✔ Enviada/.test(await mias(p))), '«Incidencias que levantaste»: ✔ Enviada');
    ok(/Le levantaste una incidencia a las \d\d:\d\d: Mal uso del EPP/.test(await p.textContent('#res')), 'su resultado lo dice: «Le levantaste una incidencia a las …: Mal uso del EPP»');
    await p.screenshot({ path: 'tests/referencia/pantalla/sup_incidencia_guardada.png' });

    // ── 3) Sin internet: se queda en el teléfono y se manda sola al volver la señal; el nombre ya lo recuerda ──
    await ctx.setOffline(true);
    await p.click('#res [data-inc]');
    await p.waitForSelector('#v-inc:not([hidden])');
    ok(await p.inputValue('#inc-quien') === 'Juan Pérez', 'su nombre ya lo recuerda el teléfono');
    await p.click('#inc-tipos [data-tipo="TRABAJO"]');
    await p.click('#inc-guardar');
    await p.waitForSelector('#v-inc', { state: 'hidden' });
    ok(await hasta(async () => /Por enviar/.test(await mias(p))), 'sin internet: «⏳ Por enviar»');
    await espera(800);
    ok(cuantas('S_TRABAJO') === '0', '…todavía no llega al servidor');
    await ctx.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(() => cuantas('S_TRABAJO') === '1'), 'al volver la señal se manda sola');
    ok(await hasta(async () => !/Por enviar/.test(await mias(p))), '…y ya dice «Enviada»');

    // ── 4) «Deshacer» al guardar ──
    await p.click('#res [data-inc]');
    await p.waitForSelector('#v-inc:not([hidden])');
    await p.click('#inc-tipos [data-tipo="EQUIPO"]');
    await p.click('#inc-guardar');
    await p.waitForSelector('#toast .deshacer');
    await p.click('#toast .deshacer');
    await espera(1500);
    ok(await hasta(() => cuantas('S_EQUIPO') === '0'), '«Deshacer»: no queda en el servidor');
    ok(!/Sin el equipo adecuado/.test(await mias(p)), '…ni en el teléfono');

    // ── 5) «Quitar» (lo anotado por error) desde «Incidencias que levantaste» ──
    await p.evaluate(() => { document.getElementById('mis-inc').open = true; });
    await p.click('#mis-inc-l li:has-text("Mal uso del EPP") [data-quitar]');
    ok(await hasta(() => cuantas('S_EPP') === '0'), '«Quitar»: se quita del servidor (con su foto)');

    // ── 6) El código de PRUEBA: así se levanta una, pero no se guarda ──
    const antes = sql("SELECT COUNT(*) FROM accesos_incidencias");
    await leerQR(p, '#b-escanear', '99999');
    await p.click('#res [data-inc]');
    await p.waitForSelector('#v-inc:not([hidden])');
    ok(await p.isVisible('#inc-prueba') && /PERSONA DE PRUEBA/.test(await p.textContent('#inc-persona')), 'con el código de PRUEBA la ventana lo dice');
    await p.click('#inc-tipos [data-tipo="EPP"]');
    await p.click('#inc-guardar');
    ok(/Código de PRUEBA/.test(await toast(p)), '«Código de PRUEBA: así se guarda una incidencia (ésta no se guardó)»');
    await espera(800);
    ok(sql("SELECT COUNT(*) FROM accesos_incidencias") === antes, '…y no se guardó nada');

    // ── 7) Si Administración cambia el enlace con algo por enviar, se manda con el enlace nuevo ──
    await leerQR(p, '#b-escanear', 'AVBA-0412');
    await ctx.setOffline(true);
    await p.click('#res [data-inc]');
    await p.waitForSelector('#v-inc:not([hidden])');
    await p.click('#inc-tipos [data-tipo="SENAL"]');
    await p.fill('#inc-detalle', 'Cruzó la barricada del área de izaje');
    await p.click('#inc-guardar');
    ok(await hasta(async () => /Por enviar/.test(await mias(p))), 'sin internet: por enviar');
    r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: CDU });
    const url2 = r.url;
    await ctx.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(() => p.isVisible('#enlace-mal')), 'el enlace de antes ya no sirve: la pantalla lo dice');
    ok(cuantas('S_SENAL') === '0', '…y no se guardó con él');
    await p.goto(url2);
    ok(await hasta(() => cuantas('S_SENAL') === '1', 10000), 'con el enlace nuevo, lo que estaba por enviar se manda solo');

    // ── 8) La caseta de CDU: al leer su credencial en la ENTRADA, la pantalla en morado con la incidencia del supervisor ──
    const cc = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await cc.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', ses('punto1', { turno: 'D' })]);
    await cc.addInitScript(camara);
    const c = await cc.newPage();
    c.on('pageerror', e => { fallas++; console.log('  [error de la caseta] ' + e.message); });
    c.on('dialog', d => d.accept());
    await c.goto(CDU + 'accesos.html');
    await c.waitForFunction(() => !!window.CA_LECTOR_QR, null, { timeout: 10000 });
    await c.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 2; } catch (e) { return false; } }, null, { timeout: 10000 });
    await c.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(() => c.evaluate(() => { try { return (JSON.parse(localStorage.getItem('ca_accesos_fichas') || '{}').inc || []).some(x => x.sup === 1 && x.tn); } catch (e) { return false; } })),
       'la tableta de la caseta recibe la incidencia del supervisor (con su nombre de tipo)');
    await c.click('.cap.ent');
    await c.waitForSelector('#lqr:not([hidden])');
    await c.evaluate(u => window.__qr(u), svgQR('AVBA-0412'));
    await c.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    await c.evaluate(() => window.__qr(null));
    const h = { clase: await c.getAttribute('#hecho', 'class'), texto: (await c.textContent('#hecho')).replace(/\s+/g, ' ') };
    ok(/morado/.test(h.clase) && /TIENE UNA INCIDENCIA/.test(h.texto) && /NO RESPETA SEÑALAMIENTOS O BARRICADAS/.test(h.texto) && /Cruzó la barricada/.test(h.texto) && /JUAN PÉREZ \(supervisor\)/.test(h.texto),
       'ENTRADA de LUCIA: la pantalla en morado con «NO RESPETA SEÑALAMIENTOS O BARRICADAS», el comentario y «JUAN PÉREZ (supervisor)»');
    await c.screenshot({ path: 'tests/referencia/pantalla/sup_incidencia_caseta.png' });
    await c.evaluate(() => { const x = document.getElementById('hecho'); if (!x.hidden) x.click(); });
    ok(await hasta(async () => /NO RESPETA SEÑALAMIENTOS O BARRICADAS/.test(await c.textContent('#lista-inc')) && /Supervisión en planta · JUAN PÉREZ/.test(await c.textContent('#lista-inc'))),
       'la lista del turno la enseña: «Supervisión en planta · JUAN PÉREZ»');
    await cc.close();
    await ctx.close();
  } catch (e) {
    fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
