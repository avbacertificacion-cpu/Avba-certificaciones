// El QR PROPIO del personal de AVBA en CDU, en pantalla (regla ids.propios; pedido del usuario: «que se pueda dar de alta al
// personal únicamente de AVBA. Se le asigne un QR automáticamente y funcione para ingresos y egresos, que sea independiente a lo de
// la base»): en Control de asistencia → Colaboradores (Nómina), al agregar a alguien recibe su QR de AVBA (90001) con «Imprimir su
// QR»; «Darle su QR de AVBA» al de antes (con su carnet del cliente); «Apagar los carnets del cliente» (con aviso) y qr.html con los
// QR de AVBA. En la caseta (CDU, QR con la cámara simulada): con los carnets apagados, la ENTRADA con el carnet del cliente sale en
// ROJO «ESTE CARNET YA NO SIRVE» y no se registra; con su QR de AVBA, entra; su SALIDA con el carnet sí se registra. Personal y
// permisos no deja cambiar a quien tiene QR propio. ATC no cambia. Contra las dos plantas (tests/referencia/plantas.sh). Personas
// inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return r.json();
};
const get = async (raiz, accion, tok) => (await fetch(raiz + 'api/index.php?action=' + accion, { headers: { Authorization: 'Bearer ' + tok } })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');

async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };

// La cámara de la tableta, simulada: un lienzo donde se pinta el QR
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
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
async function leerCon(p, boton, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return { clase: await p.getAttribute('#hecho', 'class'), texto: (await p.textContent('#hecho')).replace(/\s+/g, ' ') };
}
const registros = (c, tipo) => cdu(`SELECT COUNT(*) FROM accesos_registros WHERE TRIM(LEADING '0' FROM codigo) = '${String(+c)}' AND tipo = '${tipo}'`);

(async () => {
  const b = await chromium.launch();
  try {
    // ── CDU: la base del cliente y un colaborador de antes de la regla, con su carnet del cliente (10001) ──
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'AVBA INSPECTIONS', cargo: 'SUPERVISOR' });   // 10001
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'GERARDO IVAN SOLIS MEZA', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });          // 10002
    await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' });
    const PLANTA = (await get(CDU, 'ASIS_PLANTAS', 'tok-nomina')).plantas[0].id;
    cdu(`INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (NULL, 'RAMIRO ESTEBAN VILLARREAL DUARTE', ${PLANTA}, 'SUPERVISOR', 1, NOW(), NOW())`);
    const RAMIRO = +cdu("SELECT id FROM asis_colaboradores WHERE nombre = 'RAMIRO ESTEBAN VILLARREAL DUARTE'");
    cdu(`INSERT INTO asis_credenciales (clave, colaborador_id, desde, vigente, nombre_base, empresa_base, origen, creado, usuario) VALUES ('10001', ${RAMIRO}, '${hoy} 00:00:00', 1, 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'auto', NOW(), 'automatica')`);

    const p = await pagina(b, CDU, NOMINA);
    await p.goto(CDU + 'asistencia.html');
    await p.click('#pestanas button[data-v=colab]');
    await p.waitForFunction(() => /1 colaborador activo/.test(document.getElementById('c-n').textContent));
    ok(/1 colaborador no tiene su QR de AVBA.*«Darle su QR de AVBA»/.test(await texto(p, '#c-cred-aviso')) && await texto(p, '#c-dar') === 'Darle su QR de AVBA',
       'CDU: el aviso dice quién no tiene su QR de AVBA y el botón «Darle su QR de AVBA»');
    let fila = await texto(p, '#c-lista');
    ok(/Sin QR de AVBA/.test(fila) && /Carnet del cliente 10001/.test(fila) && await p.locator('#c-lista button[data-dar]').count() === 1, 'su renglón: «Sin QR de AVBA» y su carnet del cliente aparte, con «Darle su QR»');
    ok(await p.isVisible('#c-propios') && /Cada colaborador tiene su QR de AVBA/.test(await texto(p, '#c-propios')) && await p.isHidden('#c-base'),
       'arriba explica el QR de AVBA (ya no dice que el personal se agrega solo de la base)');

    // ── Agregar a alguien: recibe su QR de AVBA al guardar ──
    await p.click('#c-nuevo');
    ok(/Al guardar recibe su QR de AVBA/.test(await texto(p, '#fc-qr')) && await texto(p, '#fc-l-cred') === 'Carnet del cliente (opcional)', 'la ficha nueva lo dice: «Al guardar recibe su QR de AVBA»');
    await p.fill('#fc-nombre', 'NORMA ISELA TREVIÑO GARZA');
    await p.fill('#fc-puesto', 'CONTROL DE ACCESOS');
    await p.selectOption('#fc-planta', String(PLANTA));
    await p.click('#fc-guardar');
    await p.waitForFunction(() => /QR AVBA 90001/.test(document.getElementById('c-lista').textContent));
    ok(await p.getAttribute('#c-lista a[data-imprimir]', 'href') === 'qr.html?ids=90001', 'NORMA ya tiene su QR de AVBA (90001) y «Imprimir su QR»');
    ok(cdu("SELECT CONCAT_WS('|', nombre, empresa, cargo) FROM personal WHERE clave = '90001'") === 'NORMA ISELA TREVIÑO GARZA|AVBA INSPECTIONS|CONTROL DE ACCESOS', '…y está en la base con ese ID');
    await p.click('#c-lista button[data-c="' + cdu("SELECT id FROM asis_colaboradores WHERE nombre = 'NORMA ISELA TREVIÑO GARZA'") + '"]');
    ok(/Su QR de AVBA: 90001/.test(await texto(p, '#fc-qr')) && await p.inputValue('#fc-cred') === '', 'en su ficha: «Su QR de AVBA: 90001» (no va en el campo del carnet del cliente)');
    await p.click('#fc-cancelar');

    // ── «Darle su QR de AVBA» al de antes ──
    await p.click('#c-dar');
    await p.waitForSelector('#cn-guardar:not([hidden])');
    ok(await texto(p, '#cn-tit') === 'Darles su QR de AVBA' && /RAMIRO ESTEBAN VILLARREAL DUARTE recibe su QR de AVBA: el 90002/.test(await texto(p, '#cn-res'))
       && await texto(p, '#cn-guardar') === 'Darle su QR de AVBA' && await p.isHidden('#c-propios'), 'la revisión: «RAMIRO … recibe su QR de AVBA: el 90002»');
    await p.click('#cn-guardar');
    await p.waitForSelector('#cn-imprimir:not([hidden])');
    ok(/Listo: RAMIRO ESTEBAN VILLARREAL DUARTE ya tiene su QR de AVBA, el 90002/.test(await texto(p, '#cn-res')) && await p.getAttribute('#cn-imprimir', 'href') === 'qr.html?ids=90002',
       'listo, con «Imprimir sus QR»');
    await p.click('#cn-cerrar');

    // ── Apagar los carnets del cliente ──
    await p.waitForFunction(() => /siguen sirviendo/.test(document.getElementById('c-propios').textContent));
    ok(/2 colaboradores lo tienen/.test(await texto(p, '#c-propios')) && /de 1 persona con QR de AVBA siguen sirviendo/.test(await texto(p, '#c-propios'))
       && await texto(p, '#c-apagar') === 'Apagar los carnets del cliente (1)', 'los carnets del cliente siguen sirviendo; botón «Apagar los carnets del cliente (1)»');
    await p.click('#c-apagar');
    await p.waitForFunction(() => /ya no sirven/.test(document.getElementById('c-propios').textContent));
    ok(/desde el \d\d\/\d\d\/\d{4} a las \d\d:\d\d, NOMINA DE PRUEBA/.test(await texto(p, '#c-propios')) && /Carnet del cliente 10001 \(apagado\)/.test(await texto(p, '#c-lista'))
       && await texto(p, '#c-apagar') === 'Volver a encender los carnets del cliente', 'apagados: lo dice (cuándo y quién), el carnet dice «(apagado)» y se puede volver a encender');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_asis_qr_propio.png', fullPage: true });

    // ── La hoja de los QR de AVBA ──
    await p.click('#c-qr');
    await p.waitForURL(/qr\.html\?quien=asistencia/);
    await p.waitForFunction(() => /2 etiquetas listas/.test(document.getElementById('estado').textContent), null, { timeout: 15000 });
    ok((await p.$$eval('#hoja .etq', l => l.map(e => e.dataset.qr))).join() === '90001,90002' && /QR AVBA 90001/.test(await texto(p, '#hoja')) && /2 con su QR de AVBA/.test(await texto(p, '#c-asis')),
       '«Imprimir los QR de AVBA»: sólo los suyos (90001 y 90002), «QR AVBA 90001»');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_asis_qr.png' });
    await p.context().close();

    // ── La caseta: el carnet del cliente apagado no deja entrar; su QR de AVBA sí ──
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } },
                            ['ca_cdu_sesion', { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'PUNTO1', turno: 'D', llave_envio: llave('punto1') }]);
    await ctx.addInitScript(camara);
    const g = await ctx.newPage();
    g.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    g.on('dialog', d => d.accept());
    await g.goto(CDU + 'accesos.html');
    await g.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.sustituidos && x.sustituidos['10001'] === '90002'; } catch (e) { return false; } }, null, { timeout: 10000 })
      .then(() => ok(true, 'la tableta sabe que el carnet 10001 ya no sirve (su QR de AVBA es el 90002)'), () => ok(false, 'la tableta no recibió los carnets apagados'));
    let h = await leerCon(g, '.cap.ent', '10001');
    ok(/vetado/.test(h.clase) && /ESTE CARNET YA NO SIRVE/.test(h.texto) && /USA TU QR DE AVBA/.test(h.texto) && /90002/.test(h.texto),
       'ENTRADA con el carnet del cliente: ROJO «ESTE CARNET YA NO SIRVE · usa tu QR de AVBA (90002)»');
    await g.screenshot({ path: 'tests/referencia/pantalla/cdu_carnet_apagado.png' });
    h = await leerCon(g, '.cap.ent', '90002');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto) && !/vetado/.test(h.clase), 'con su QR de AVBA (90002): ENTRADA REGISTRADA');
    h = await leerCon(g, '.cap.sal', '10001');
    ok(/SALIDA REGISTRADA/.test(h.texto) && !/vetado/.test(h.clase), 'su SALIDA con el carnet del cliente sí se registra');
    await espera(2500);
    ok(registros('10001', 'entrada') === '0' && registros('90002', 'entrada') === '1' && registros('10001', 'salida') === '1', 'en el servidor: la entrada con el carnet apagado no, la de su QR sí, y la salida sí');
    ok(cdu("SELECT COUNT(*) FROM accesos_incidencias WHERE TRIM(LEADING '0' FROM codigo) = '10001'") === '0', 'pasar el carnet apagado no es una incidencia');
    await ctx.close();

    // ── Personal y permisos: quien tiene QR propio se cambia en la asistencia ──
    const ad = await pagina(b, CDU, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMIN' });
    await ad.goto(CDU + 'personal.html?id=90001');
    await ad.waitForSelector('#per-propio:not([hidden])', { timeout: 8000 });
    ok(await ad.isHidden('#p-guardar') && await ad.isHidden('#p-eliminar') && await ad.isDisabled('#p-nombre') && /Control de asistencia → Colaboradores/.test(await texto(ad, '#per-propio')),
       'Personal y permisos: «Es personal de AVBA con su QR propio…», sin Guardar ni Quitar');
    await ad.context().close();

    // ── ATC: nada de esto ──
    await post(ATC, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' });
    const pa = (await get(ATC, 'ASIS_PLANTAS', 'tok-nomina')).plantas[0].id;
    await post(ATC, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'LUCIA FERNANDA OCHOA MIRELES', planta_id: pa });
    const a = await pagina(b, ATC, NOMINA);
    await a.goto(ATC + 'asistencia.html');
    await a.click('#pestanas button[data-v=colab]');
    await a.waitForFunction(() => /1 colaborador activo/.test(document.getElementById('c-n').textContent));
    ok(await a.isHidden('#c-dar') && await a.isHidden('#c-qr') && await a.isHidden('#c-propios') && !/QR de AVBA/.test(await texto(a, '#c-lista')), 'ATC: sin QR de AVBA ni «Darles credencial»');
    await a.click('#c-nuevo');
    ok(await a.isHidden('#fc-qr') && await texto(a, '#fc-l-cred') === 'Número de su credencial de acceso', 'ATC: la ficha como siempre');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
