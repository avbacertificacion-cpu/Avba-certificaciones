// Los PAGOS DE NÓMINA en pantalla (Control de asistencia → «Pagos»; api/Pagos.php; cuidado 36). Pedido del usuario: «un apartado de
// pagos de nómina en donde me muestre la cantidad total que debo pagar por persona, así como los datos de pago que subió cada uno.
// Adicional, adjuntar el comprobante de pago». Nómina abre la semana pasada: sin sueldos, la caja «Sueldo por día de cada puesto» se
// abre sola con el aviso; pone el sueldo de cada puesto y a una persona el suyo; cada tarjeta dice su desglose y su total, sus datos de
// pago (el banco y los últimos 4 números; «Ver la CLABE completa» con «Copiar») o «Sin datos de pago», y Nómina los captura (tarjeta con
// su dígito de control, CLABE o cuenta; «Ver el número completo»); registra un pago con su comprobante (sin él no) y la tarjeta pasa a
// la pestaña «Pagados» con «Ver comprobante»; quitar el pago; una pestaña por puesto, con su turno; el Excel de la semana y el de un
// puesto. En un teléfono de 390 px nada se sale de lado. La vista previa sólo ve. Contra la planta CDU (tests/referencia/plantas.sh).
// Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const cdu = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const D0 = dia(dia(hoy, -new Date(hoy + 'T12:00:00Z').getUTCDay()), -7);    // el domingo de la semana pasada
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');
const luhn = base => { let s = 0; for (let i = 0; i < base.length; i++) { let d = +base[base.length - 1 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } s += d; } return base + ((10 - s % 10) % 10); };
const T1 = luhn('411111000012345');     // un número de tarjeta inventado con su dígito de Luhn
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };

async function pagina(b, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.dijo = d.message(); return p.dice === 'no' ? d.dismiss() : d.accept(d.type() === 'prompt' ? 'Comprobante equivocado' : undefined); });
  return p;
}
const tarjeta = nombre => `.pago:has(b:text-is("${nombre}"))`;
async function abrirPagos(p) {
  await p.goto(CDU + 'asistencia.html');
  await p.click('#pestanas button[data-v=pagos]');
  await p.waitForSelector('#pg-lista .pago, #pg-lista .nota, #pg-lista .aviso');
  await p.click('#p-ant');                                    // la semana pasada
  await p.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d), dma(D0));
  await p.waitForSelector('#pg-lista .pago');
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 8000 });
  return (await texto(p, '#toast'));
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente de la semana pasada (por la API) ──
    await post(CDU, 'ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const RAMIRO = (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Control de acceso', planta_id: PL, foraneo: 1 })).id;
    const LUCIA = (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'LUCIA MENDEZ RIOS', puesto: 'Paramédicos', planta_id: PL, infonavit: 1, infonavit_monto: '850.50' })).id;
    // MARTHA ya estaba esa semana (dada de alta antes) pero no tiene días: nada que pagar
    const MARTHA = (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'MARTHA PRUEBA SIN DIAS', puesto: 'Punto de hidratación', planta_id: PL })).id;
    cdu(`UPDATE asis_colaboradores SET creado = '${dia(D0, -30)} 08:00:00' WHERE id = ${+MARTHA}`);
    const marcas = [];
    for (let n = 0; n < 7; n++) marcas.push({ uid: `pagos-pant-r-${n}`, colaborador_id: RAMIRO, estado: 'A', fecha: dia(D0, n), capturado: `${hoy} 08:00:00` });
    for (let n = 0; n < 6; n++) marcas.push({ uid: `pagos-pant-l-${n}`, colaborador_id: LUCIA, estado: 'A', fecha: dia(D0, n), capturado: `${hoy} 08:00:00` });
    const mr = await post(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas });
    await post(CDU, 'ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 300, desde: D0 });
    // RAMIRO manda su registro con su CLABE y Nómina lo aprueba
    const K = (/k=([A-Za-z0-9_-]{32})$/.exec((await post(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: CDU })).url || '') || [])[1];
    const fd = new FormData();
    for (const [a, v] of Object.entries({ action: 'REG_ENVIAR', uid: 'reg-pp-1', token: 'T'.repeat(40), nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', qr_pedido: '', sangre: 'O+',
      altura: '1.72', peso: '80', ident_tipo: 'PASAPORTE', ident_otra: '', clabe: C1, titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE', consentimiento: '1' })) fd.append(a, v);
    fd.append('frente', new Blob([PNG], { type: 'image/png' }), 'frente.png');
    await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { 'X-Registro': K }, body: fd })).json();
    const regId = cdu("SELECT id FROM asis_registros WHERE uid = 'reg-pp-1'");
    const ap = await post(CDU, 'REG_APROBAR', 'tok-nomina', { id: +regId, colaborador_id: RAMIRO, puesto: 'CONTROL DE ACCESO', turno: 'D' });
    ok(ap.status === 'success' && mr.guardadas === 13, 'preparado: dos colaboradores, sus días de la semana pasada y el registro aprobado de RAMIRO');

    // ── Nómina abre «Pagos» en la semana pasada: todavía sin sueldos ──
    const n = await pagina(b, NOMINA);
    await abrirPagos(n);
    ok(/domingo/.test(await texto(n, '#p-sem')) && (await texto(n, '#p-sem')).includes(dma(dia(D0, 6))), 'la semana de la nómina, de domingo a sábado: ' + await texto(n, '#p-sem'));
    ok(await n.$eval('#p-puestos-caja', d => d.open), 'sin sueldos, «Sueldo por día de cada puesto» se abre sola');
    ok(/2 personas no tienen sueldo por día/.test(await texto(n, '#p-aviso')), 'y el aviso lo dice: ' + await texto(n, '#p-aviso'));
    ok(/sin sueldo por día/.test(await texto(n, tarjeta('LUCIA MENDEZ RIOS'))), 'la tarjeta de LUCIA dice «sin sueldo por día»');

    // ── El sueldo de cada puesto ──
    await n.click('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-cambiar]');
    await n.fill('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-monto]', '450');
    await n.click('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-guardar]');
    ok(/CONTROL DE ACCESO es de \$450\.00/.test(await toast(n, /CONTROL DE ACCESO/)), 'Nómina pone $450 a «Control de acceso»');
    await n.waitForFunction(() => /\$5,250\.00/.test(document.querySelector('#pg-lista').textContent));
    await n.click('.pto[data-pto="PARAMEDICOS"] [data-pto-cambiar]');
    await n.fill('.pto[data-pto="PARAMEDICOS"] [data-pto-monto]', '520');
    await n.click('.pto[data-pto="PARAMEDICOS"] [data-pto-guardar]');
    await toast(n, /PARAMEDICOS/);
    await n.waitForFunction(() => /\$2,269\.50/.test(document.querySelector('#pg-lista').textContent));
    // ── El reporte de la semana en Excel: la asistencia de cada día y el monto de cada quien, una hoja por turno ──
    const [bajada] = await Promise.all([n.waitForEvent('download', { timeout: 15000 }), n.click('#p-excel')]);
    ok(/^ASISTENCIA_PAGOS_\d{4}-\d{2}-\d{2}_[0-9a-f]{12}\.xlsx$/.test(bajada.suggestedFilename()), '«📥 Reporte de la semana (Excel)» lo baja: ' + bajada.suggestedFilename());
    const rutaX = path.join(__dirname, 'asis_pagos_reporte.xlsx');
    await bajada.saveAs(rutaX);
    const hojas = require('child_process').execSync(`python3 -c "import openpyxl,sys; print('|'.join(openpyxl.load_workbook(sys.argv[1]).sheetnames))" ${rutaX}`).toString().trim();
    ok(/^Resumen\|/.test(hojas) && /Turno de día/.test(hojas), 'el Excel trae el resumen y una hoja por turno: ' + hojas);
    ok(/Reporte listo/.test(await toast(n, /Reporte listo/)), 'y lo dice');
    const tr = await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'));
    ok(/7 días × \$450\.00 \(de su puesto\)\s*\$3,150\.00/.test(tr) && /Apoyo a foráneo\s*\$2,100\.00/.test(tr) && /Total a pagar\s*\$5,250\.00/.test(tr), 'RAMIRO: 7 × $450 + apoyo $2,100 = $5,250 (el desglose)');
    const tl = await texto(n, tarjeta('LUCIA MENDEZ RIOS'));
    ok(/6 días × \$520\.00/.test(tl) && /Infonavit\s*−\$850\.50/.test(tl) && /Total a pagar\s*\$2,269\.50/.test(tl), 'LUCIA: 6 × $520 − Infonavit $850.50 = $2,269.50');
    ok(/\$7,519\.50/.test(await texto(n, '#p-resumen')) && /Por pagar \(2\)/.test(await texto(n, '#p-resumen')), 'arriba: el total de la semana y por pagar (2)');
    ok(await n.isHidden('#p-aviso'), 'con sueldos ya no hay aviso');

    // ── Los datos de pago ──
    ok(/BBVA MÉXICO · CLABE ···· 7899/.test(tr) && /A nombre de: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tr) && !tr.includes(C1), 'RAMIRO: su banco y los últimos 4 números de su CLABE (no la completa)');
    ok(/Sin datos de pago: no tiene un registro aprobado/.test(tl), 'LUCIA: «Sin datos de pago»');
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-ver-clabe-pago]');
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' .clabe');
    ok((await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' .clabe')) === C1.replace(/^(\d{3})(\d{3})(\d{11})(\d)$/, '$1 $2 $3 $4'), '«Ver la CLABE completa» la enseña en grupos');
    ok(await n.isVisible(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-clabe]'), '…con «Copiar»');
    // Pedido del usuario: «así como da la opción de copiar la clave interbancaria. También debe existir la opción de copiar el nombre»
    await n.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B.replace(/\/$/, '') });
    const portapapeles = () => n.evaluate(() => navigator.clipboard.readText());
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-clabe]');
    ok(/CLABE copiada/.test(await toast(n, /CLABE copiada/)) && await portapapeles() === C1, '«Copiar» la CLABE: queda en el portapapeles');
    ok(await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-nombre]') === 'Copiar el nombre', 'junto al titular, «Copiar el nombre»');
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-nombre]');
    ok(/Nombre copiado: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await toast(n, /Nombre copiado/)) && await portapapeles() === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
       '«Copiar el nombre» copia el nombre del titular de la cuenta');
    // Un teléfono sin el portapapeles del navegador: se copia con un campo oculto
    await n.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-nombre]');
    ok(/Nombre copiado/.test(await toast(n, /Nombre copiado|No se pudo copiar/)) && await n.locator('body > textarea').count() === 0, 'sin el portapapeles del navegador también se copia (y no deja nada en la página)');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos_copiar.png'), clip: await n.locator(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE')).boundingBox() });

    // ── Los datos de pago que captura Nómina (pedido del usuario, con la foto de la tarjeta de un supervisor: no todos tienen CLABE) ──
    const TL = tarjeta('LUCIA MENDEZ RIOS');
    ok(await texto(n, TL + ' [data-cuenta-editar]') === 'Poner datos de pago' && await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-cuenta-editar]') === 'Cambiar datos de pago',
       '«Poner datos de pago» a quien no tiene y «Cambiar datos de pago» a quien sí');
    await n.click(TL + ' [data-cuenta-editar]');
    await n.waitForSelector(TL + ' form[data-form-cuenta]');
    ok(await n.isChecked(TL + ' input[name=tipo][value=T]') && await n.isVisible('#pc-banco'), 'el formulario empieza en «Tarjeta de débito», con el banco');
    await n.fill('#pc-num', T1.slice(0, 15) + ((+T1[15] + 1) % 10));
    ok(/no cuadra/.test(await texto(n, '[data-pc-num-tx]')), 'un número con el último dígito mal: «no cuadra», al escribirlo');
    await n.fill('#pc-banco', 'BANCOPPEL');
    await n.click('[data-pc-mio]');
    ok(await n.inputValue('#pc-tit') === 'LUCIA MENDEZ RIOS', '«Está a su nombre» pone su nombre');
    await n.click('form[data-form-cuenta] button[type=submit]');
    ok(/no cuadra/.test(await toast(n, /no cuadra/)), 'y no se guarda');
    await n.fill('#pc-num', T1.replace(/(\d{4})(?=\d)/g, '$1 '));
    ok(/✔ Número de tarjeta válido/.test(await texto(n, '[data-pc-num-tx]')), 'el bueno, con espacios: «✔ Número de tarjeta válido»');
    await n.check(TL + ' input[name=tipo][value=C]');
    ok(await n.isHidden('#pc-banco') && /16 de 18|de 18 números/.test(await texto(n, '[data-pc-num-tx]')), 'con «CLABE» el banco sale de la CLABE y cuenta sus 18 números');
    await n.check(TL + ' input[name=tipo][value=T]');
    await n.fill('#pc-nota', 'Tarjeta de nómina');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos_cuenta_form.png'), clip: await n.locator(TL).boundingBox() });
    await n.click('form[data-form-cuenta] button[type=submit]');
    ok(new RegExp('Datos de pago de LUCIA MENDEZ RIOS: Tarjeta BANCOPPEL ···· ' + T1.slice(-4)).test(await toast(n, /Datos de pago de/)), 'se guarda y lo dice');
    await n.waitForSelector(TL + ' form[data-form-cuenta]', { state: 'detached' });
    await n.waitForSelector(TL + ' .pcta:has-text("Tarjeta ····")');
    const tlc = await texto(n, TL);
    ok(new RegExp('BANCOPPEL · Tarjeta ···· ' + T1.slice(-4)).test(tlc) && /A nombre de: LUCIA MENDEZ RIOS/.test(tlc) && /Los capturó NOMINA DE PRUEBA el .* · Tarjeta de nómina/.test(tlc) && !tlc.includes(T1),
       'su tarjeta: BANCOPPEL · Tarjeta ···· ' + T1.slice(-4) + ', quién la capturó y la nota (no el número completo)');
    await n.click(TL + ' [data-ver-clabe-pago]');
    await n.waitForSelector(TL + ' .clabe');
    ok(await texto(n, TL + ' .clabe') === T1.replace(/(\d{4})(?=\d)/g, '$1 ') && await texto(n, TL + ' [data-ver-clabe-pago], ' + TL + ' [data-copiar-clabe]') === 'Copiar', '«Ver el número completo» en grupos de 4, con «Copiar»');
    await n.click(TL + ' [data-cuenta-editar]');
    await n.waitForSelector(TL + ' form[data-form-cuenta]');
    ok(await n.inputValue('#pc-num') === T1 && await n.inputValue('#pc-banco') === 'BANCOPPEL' && await n.isVisible(TL + ' [data-quitar-cuenta]'), '«Cambiar datos de pago» trae lo de ahora (y «Quitar estos datos»)');
    await n.click('[data-cancelar-cuenta]');
    await n.waitForSelector(TL + ' form[data-form-cuenta]', { state: 'detached' });

    // ── A LUCIA, su propio sueldo ──
    await n.click(tarjeta('LUCIA MENDEZ RIOS') + ' [data-cambiar-sueldo]');
    await n.fill('#ps-monto', '600');
    await n.click('[data-sueldo-guardar]');
    ok(/LUCIA MENDEZ RIOS gana \$600\.00/.test(await toast(n, /LUCIA MENDEZ RIOS gana/)), 'LUCIA gana distinto a su puesto: $600');
    await n.waitForFunction(() => /\$2,749\.50/.test(document.querySelector('#pg-lista').textContent));
    ok(/6 días × \$600\.00 \(su sueldo\)/.test(await texto(n, tarjeta('LUCIA MENDEZ RIOS'))), 'su tarjeta dice «su sueldo»');

    // ── Registrar el pago de RAMIRO con su comprobante ──
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-registrar-pago]');
    ok(await n.inputValue('#pp-monto') === '5250.00' && await n.inputValue('#pp-fecha') === hoy, 'el formulario trae el total y la fecha de hoy');
    n.dice = 'no'; await n.click('form[data-form-pago] button[type=submit]');
    ok(/No adjuntaste el comprobante[^]*sin comprobante\?/.test(n.dijo || '') && cdu('SELECT COUNT(*) FROM asis_pagos') === '0' && await n.isVisible('form[data-form-pago]'),
       'sin comprobante pregunta antes de guardar; con «Cancelar» no se guarda nada: ' + (n.dijo || '').replace(/\s+/g, ' '));
    n.dice = '';
    await n.setInputFiles('form[data-form-pago] input[name=comprobante]', { name: 'Comprobante SPEI.pdf', mimeType: 'application/pdf', buffer: PDF });
    ok(/Comprobante SPEI\.pdf/.test(await texto(n, 'form[data-form-pago] [data-archivo]')), 'dice qué archivo se adjuntó');
    await n.fill('#pp-ref', 'SPEI 777');
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/Pago de \$5,250\.00 a RAMIRO.*Pasó a la pestaña «Pagados»/.test(await toast(n, /Pago de/)), 'el pago se guarda y el aviso dice que pasa a «Pagados»');
    // Pedido del usuario: la tarjeta se pone en verde y se va de «Por pagar» a la pestaña «Pagados»
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + '.pagado.recien');
    ok(/✔ Pagado · pasa a la pestaña «Pagados»/.test(await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' .sale')), 'un momento en verde en «Por pagar»: «✔ Pagado · pasa a la pestaña «Pagados»»');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos_recien.png'), fullPage: true });
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'), { state: 'detached', timeout: 6000 });
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('LUCIA MENDEZ RIOS')), '…y se va: en «Por pagar» sólo queda LUCIA');
    ok(await texto(n, '#p-filtro [data-n=pend]') === '1' && await texto(n, '#p-filtro [data-n=pag]') === '1', 'las pestañas: Por pagar (1) y Pagados (1)');
    ok(/Pagado \(1\)/.test(await texto(n, '#p-resumen')) && /Por pagar \(1\)/.test(await texto(n, '#p-resumen')), 'arriba: pagado (1) y por pagar (1)');

    // ── La pestaña «Pagados» ──
    await n.click('#p-filtro button[data-f=pag]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + '.pagado'), '«Pagados»: sólo RAMIRO, en verde');
    const tp = await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'));
    ok(/✔ Pagado \$5,250\.00 el/.test(tp) && /Ref\. SPEI 777/.test(tp) && /NOMINA DE PRUEBA/.test(tp) && !/pasa a la pestaña/.test(tp), 'la tarjeta: «Pagado», la referencia y quién lo registró');
    const href = await n.getAttribute(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' a[data-comprobante]', 'href');
    ok(/Ver comprobante \(PDF\)/.test(tp) && /tipo=pago_comprobante/.test(href), '«Ver comprobante (PDF)»');
    const resp = await n.request.get(CDU + href);
    ok(resp.status() === 200 && (await resp.body()).equals(PDF), '…abre el PDF que se adjuntó');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos.png'), fullPage: true });
    await n.click('#p-filtro button[data-f=pend]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('LUCIA MENDEZ RIOS')), '«Por pagar»: sólo LUCIA');
    await n.fill('#p-q', 'lucia');
    ok(await n.locator('#pg-lista .pago').count() === 1, 'buscar por nombre');
    await n.fill('#p-q', 'ramiro');
    ok(/Nadie con esa búsqueda en «Por pagar»/.test(await texto(n, '#pg-lista')), 'la búsqueda es de la pestaña (RAMIRO ya está en «Pagados»)');
    await n.fill('#p-q', '');
    // «Nada que pagar»: quien no tiene días ni nada que pagar esta semana (no está pendiente)
    ok(await n.isVisible('#p-filtro button[data-f=cero]') && await texto(n, '#p-filtro [data-n=cero]') === '1', '«Nada que pagar (1)»: MARTHA, sin días esa semana');
    await n.click('#p-filtro button[data-f=cero]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && /Sin días laborados esta semana/.test(await texto(n, tarjeta('MARTHA PRUEBA SIN DIAS'))), '…con su tarjeta: «Sin días laborados esta semana: nada que pagar»');

    // ── Quitar el pago: regresa a «Por pagar» ──
    await n.click('#p-filtro button[data-f=pag]');
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-quitar-pago]');
    ok(/Se quitó el pago de \$5,250\.00.*Regresó a la pestaña «Por pagar»/.test(await toast(n, /Se quitó/)), 'quitar el pago (pregunta por qué) y regresa a «Por pagar»');
    await n.waitForFunction(() => /Todavía no hay pagos registrados esta semana/.test(document.getElementById('pg-lista').textContent));
    ok(await texto(n, '#p-filtro [data-n=pag]') === '0' && await texto(n, '#p-filtro [data-n=pend]') === '2', '«Pagados» queda vacía y «Por pagar» con 2');
    await n.click('#p-filtro button[data-f=pend]');
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-registrar-pago]');
    ok(cdu("SELECT quitado_motivo FROM asis_pagos WHERE vigente IS NULL") === 'Comprobante equivocado', 'queda en el historial con el motivo');

    // ── Las pestañas de cada puesto (pedido del usuario: «separar supervisores, paramédicos, control de acceso y demás puestos en pestañas
    //    diferentes. Y en cada pestaña poner turno de día, turno de noche en caso de que aplique») ──
    const pestanas = await n.$$eval('#p-ptos button', bs => bs.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(pestanas.join(' | ') === 'Todos los puestos 3 | Control de acceso 1 | Paramédicos 1 | Punto de hidratación 1',
       'una pestaña por puesto, con el nombre de la lista de la planta y cuántos: ' + pestanas.join(' | '));
    ok(await n.$eval('#p-ptos [aria-selected=true]', x => x.dataset.ptoTab) === '' && await n.isHidden('#p-pto-res'), 'empieza en «Todos los puestos» (arriba sigue el total de la semana)');
    await n.click('#p-ptos [data-pto-tab="CONTROL DE ACCESO"]');
    await n.waitForSelector('#p-pto-res:not([hidden])');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE')), '«Control de acceso»: sólo RAMIRO');
    const cifrasCA = await texto(n, '#p-pto-cifras');
    ok(await texto(n, '#p-pto-tit') === 'Control de acceso · 1 persona' && /\$5,250\.00\s*Total de la semana/.test(cifrasCA) && /Por pagar \(1\)/.test(cifrasCA) && /☀ Turno de día \(1\)/.test(cifrasCA),
       'lo que suma el puesto, con su turno de día: ' + cifrasCA);
    ok(/☀ Turno de día/.test(await texto(n, '#pg-lista .gturno.D')) && await n.locator('#pg-lista .gturno').count() === 1, 'la lista con su título «☀ Turno de día»');
    ok(await texto(n, '#p-filtro [data-n=pend]') === '1' && await texto(n, '#p-filtro [data-n=pag]') === '0', '«Por pagar» y «Pagados» cuentan sólo a la gente del puesto');
    ok(/\$7,519\.50|\$7,999\.50/.test(await texto(n, '#p-resumen')), 'arriba sigue el total de toda la semana');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos_puesto.png'), fullPage: true });
    // El Excel de este puesto
    const [bajadaP] = await Promise.all([n.waitForEvent('download', { timeout: 15000 }), n.click('#p-excel-pto')]);
    const rutaP = path.join(__dirname, 'asis_pagos_puesto.xlsx');
    await bajadaP.saveAs(rutaP);
    const xp = JSON.parse(require('child_process').execSync(`python3 -c "
import json, openpyxl, sys
wb = openpyxl.load_workbook(sys.argv[1])
print(json.dumps({'hojas': wb.sheetnames, 'titulo': wb['Resumen']['A1'].value, 'nombres': [r[1] for ws in wb.worksheets[1:] for r in ws.iter_rows(min_row=7, values_only=True) if r[1]]}, ensure_ascii=False))
" ${rutaP}`).toString());
    ok(/Sólo Control de acceso$/.test(xp.titulo) && JSON.stringify(xp.hojas) === '["Resumen","Turno de día"]' && xp.nombres.join('|') === 'RAMIRO ESTEBAN VILLARREAL DUARTE|TOTAL (1 persona)',
       '«📥 Excel de este puesto»: sólo RAMIRO, con su hoja del turno de día: ' + JSON.stringify(xp));
    ok(/Reporte listo de Control de acceso/.test(await toast(n, /Reporte listo de/)), 'y lo dice');
    // Paramédicos: LUCIA todavía no tiene turno
    await n.click('#p-ptos [data-pto-tab="PARAMEDICOS"]');
    await n.waitForFunction(() => /Paramédicos/.test(document.getElementById('p-pto-tit').textContent));
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('LUCIA MENDEZ RIOS')) && /⚠ Sin turno asignado/.test(await texto(n, '#pg-lista .gturno')),
       '«Paramédicos»: LUCIA, en «⚠ Sin turno asignado» (falta ponerle su turno)');
    // Punto de hidratación: un solo turno, sin títulos de turno ni filtro
    await n.click('#p-ptos [data-pto-tab="PUNTO DE HIDRATACION"]');
    await n.waitForFunction(() => /Punto de hidratación/.test(document.getElementById('p-pto-tit').textContent));
    ok(/Nadie de «Punto de hidratación» por pagar esta semana/.test(await texto(n, '#pg-lista')), '«Punto de hidratación»: nadie por pagar (MARTHA no tiene días)');
    await n.click('#p-filtro button[data-f=cero]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.locator('#pg-lista .gturno').count() === 0 && await n.isHidden('#ft-pagos'),
       '…en «Nada que pagar», MARTHA, sin títulos de turno ni filtro por turno (es un solo turno)');
    // La pestaña se recuerda en el equipo
    await n.click('#p-ptos [data-pto-tab="CONTROL DE ACCESO"]');
    ok(await n.$eval('#p-filtro [aria-selected=true]', x => x.dataset.f) === 'pend', 'al cambiar de puesto, «Nada que pagar» (que ahí no hay) regresa a «Por pagar»');
    await abrirPagos(n);
    ok(await n.$eval('#p-ptos [aria-selected=true]', x => x.dataset.ptoTab) === 'CONTROL DE ACCESO' && await n.locator('#pg-lista .pago').count() === 1, 'al volver a abrir, sigue en «Control de acceso»');
    await n.click('#p-ptos [data-pto-tab=""]');
    ok(await n.locator('#pg-lista .pago').count() === 2 && await n.isHidden('#p-pto-res'), '«Todos los puestos»: los dos que faltan por pagar');
    await n.context().close();

    // ── En un teléfono de 390 px: pagarles a los dos deja «Por pagar» vacía ──
    const t = await pagina(b, NOMINA, 390);
    await abrirPagos(t);
    await t.click(tarjeta('LUCIA MENDEZ RIOS') + ' [data-cuenta-editar]');
    await t.waitForSelector('form[data-form-cuenta]');
    ok(await t.evaluate(() => document.documentElement.scrollWidth) <= 390, 'los datos de pago en el teléfono: nada se sale de lado');
    await t.screenshot({ path: path.join(__dirname, 'asis_pagos_cuenta_telefono.png'), clip: await t.locator(tarjeta('LUCIA MENDEZ RIOS')).boundingBox() });
    await t.click('[data-cancelar-cuenta]');
    await t.click(tarjeta('LUCIA MENDEZ RIOS') + ' [data-registrar-pago]');
    const ancho = await t.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= 390, 'en el teléfono nada se sale de lado (' + ancho + ' px)');
    await t.screenshot({ path: path.join(__dirname, 'asis_pagos_telefono.png'), fullPage: true });
    for (const nom of ['LUCIA MENDEZ RIOS', 'RAMIRO ESTEBAN VILLARREAL DUARTE']) {
      // RAMIRO, de un toque y sin comprobante (pedido del usuario, 26/12/2026: «que se pueda poner como pagado sin subir el comprobante también»)
      if (nom !== 'LUCIA MENDEZ RIOS') {
        await t.screenshot({ path: path.join(__dirname, 'asis_pagos_marcar.png'), clip: await t.locator(tarjeta(nom)).boundingBox() });
        await t.click(tarjeta(nom) + ' [data-marcar-pagado]');
        ok(/¿Marcar como pagado a RAMIRO[^]*con fecha de hoy y sin comprobante/.test(t.dijo || ''), '«✔ Marcar como pagado» confirma antes: ' + (t.dijo || '').replace(/\s+/g, ' '));
        ok(/registrado sin comprobante/.test(await toast(t, /sin comprobante/)), '…y queda pagado');
        await t.waitForSelector(tarjeta(nom), { state: 'detached', timeout: 8000 });
        continue;
      }
      await t.setInputFiles('form[data-form-pago] input[name=comprobante]', { name: 'pago.png', mimeType: 'image/png', buffer: PNG });
      await t.click('form[data-form-pago] button[type=submit]');
      await t.waitForSelector(tarjeta(nom), { state: 'detached', timeout: 8000 });
    }
    await t.waitForFunction(() => /No hay pagos pendientes/.test(document.getElementById('pg-lista').textContent));
    ok(/Todos los de esta semana ya están pagados/.test(await texto(t, '#pg-lista')) && await texto(t, '#p-filtro [data-n=pag]') === '2',
       'con todos pagados, «Por pagar» dice «✔ No hay pagos pendientes» y «Pagados (2)»');
    ok(await t.evaluate(() => document.documentElement.scrollWidth) <= 390, 'las pestañas tampoco se salen de lado');
    await t.screenshot({ path: path.join(__dirname, 'asis_pagos_telefono_vacio.png'), fullPage: true });
    await t.click('#p-ptos [data-pto-tab="PARAMEDICOS"]');
    await t.waitForSelector('#p-pto-res:not([hidden])');
    ok(await t.evaluate(() => document.documentElement.scrollWidth) <= 390, 'la pestaña de un puesto, con lo que suma, tampoco se sale de lado');
    // En «Pagados», a quien le falta el comprobante se le adjunta
    await t.click('#p-ptos [data-pto-tab=""]'); await t.click('#p-filtro button[data-f=pag]');
    const TR = tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE');
    ok(await texto(t, TR + ' [data-sin-comprobante]') === 'Sin comprobante' && await t.locator('[data-sin-comprobante]').count() === 1 && await t.isVisible(tarjeta('LUCIA MENDEZ RIOS') + ' a[data-comprobante]'),
       '«Pagados»: RAMIRO dice «Sin comprobante»; LUCIA, «Ver comprobante»');
    await t.locator(TR).screenshot({ path: path.join(__dirname, 'asis_pagos_sin_comprobante.png') });
    ok(await t.evaluate(() => document.documentElement.scrollWidth) <= 390, 'sin salirse de lado');
    await t.setInputFiles(TR + ' input[data-adjuntar]', { name: 'transferencia.png', mimeType: 'image/png', buffer: PNG });
    ok(/Se adjuntó el comprobante del pago de RAMIRO/.test(await toast(t, /Se adjuntó/)), '«📎 Adjuntar comprobante» lo sube después');
    await t.waitForSelector(TR + ' a[data-comprobante]');
    ok(await t.locator('[data-sin-comprobante]').count() === 0, '…y ya sale «Ver comprobante»');
    await t.click('#p-ptos [data-pto-tab="PARAMEDICOS"]');
    await t.screenshot({ path: path.join(__dirname, 'asis_pagos_puesto_telefono.png'), clip: await t.locator('#p-ptos').locator('xpath=..').boundingBox() });
    await t.context().close();

    // ── La vista previa (Administración, como Nómina): sólo ver ──
    const idNomina = cdu("SELECT id FROM usuarios WHERE usuario = 'nomina'");
    const v = await pagina(b, ADMIN);
    await v.goto(CDU + 'asistencia.html?como=' + idNomina);
    await v.waitForSelector('#previa:not([hidden])');
    await v.click('#pestanas button[data-v=pagos]');
    await v.click('#p-ant');
    await v.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d) && /No hay pagos pendientes/.test(document.getElementById('pg-lista').textContent), dma(D0));
    await v.click('#p-filtro button[data-f=pag]');
    await v.waitForSelector('#pg-lista .pago.pagado');
    ok(await v.locator('#pg-lista .pago').count() === 2 && await v.locator('[data-registrar-pago], [data-pto-cambiar], [data-cambiar-sueldo], [data-quitar-pago], [data-cuenta-editar], [data-marcar-pagado], [data-adjuntar]').count() === 0,
       'en la vista previa se ven los pagos (en «Pagados») sin botones para cambiar nada');
    await v.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
